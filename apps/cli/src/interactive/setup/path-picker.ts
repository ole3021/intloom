import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { t } from "../ui/messages.ts";

export interface PathPickerRequest {
  kind: "file" | "directory";
  multiple: boolean;
  title: string;
}

export type PathPickerResult =
  | { status: "selected"; paths: string[] }
  | { status: "cancelled" }
  | { status: "unavailable" | "failed"; message: string };

export interface PathPickerDependencies {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  interactive?: boolean;
  execute?: (
    file: string,
    args: readonly string[],
  ) => Promise<{ stdout: string }>;
}

const executeFile = promisify(execFile);
const pickerScript = `function run(argv) {
  var request = JSON.parse(argv[0]);
  var app = Application.currentApplication();
  app.includeStandardAdditions = true;
  var options = { withPrompt: request.title, multipleSelectionsAllowed: request.multiple };
  try {
    var picked = request.kind === "directory" ? app.chooseFolder(options) : app.chooseFile(options);
    var paths = (Array.isArray(picked) ? picked : [picked]).map(function (path) { return String(path); });
    return JSON.stringify({ status: "selected", paths: paths });
  } catch (error) {
    if (error.errorNumber === -128) return JSON.stringify({ status: "cancelled" });
    throw error;
  }
}`;

export async function pickLocalPaths(
  request: PathPickerRequest,
  dependencies: PathPickerDependencies = {},
): Promise<PathPickerResult> {
  const platform = dependencies.platform ?? process.platform;
  const env = dependencies.env ?? process.env;
  const interactive =
    dependencies.interactive ??
    Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (platform !== "darwin")
    return { status: "unavailable", message: t.unavailablePicker };
  if (
    !interactive ||
    env.SSH_CONNECTION ||
    env.SSH_CLIENT ||
    env.SSH_TTY ||
    env.CI === "true" ||
    env.CI === "1"
  )
    return { status: "unavailable", message: t.unavailablePicker };
  const execute =
    dependencies.execute ??
    ((file, args) => executeFile(file, args, { encoding: "utf8" }));
  let stdout: string;
  try {
    ({ stdout } = await execute("/usr/bin/osascript", [
      "-l",
      "JavaScript",
      "-e",
      pickerScript,
      JSON.stringify(request),
    ]));
  } catch (cause) {
    if (
      cause &&
      typeof cause === "object" &&
      "code" in cause &&
      cause.code === "ENOENT"
    )
      return { status: "unavailable", message: t.unavailablePicker };
    return { status: "failed", message: t.unavailablePicker };
  }
  try {
    const result: unknown = JSON.parse(stdout);
    if (result && typeof result === "object" && "status" in result) {
      if (result.status === "cancelled") return { status: "cancelled" };
      if (
        result.status === "selected" &&
        "paths" in result &&
        Array.isArray(result.paths) &&
        result.paths.length > 0 &&
        (request.multiple || result.paths.length === 1) &&
        result.paths.every(
          (path) =>
            typeof path === "string" &&
            path.startsWith("/") &&
            !path.includes("\0"),
        )
      )
        return { status: "selected", paths: result.paths };
    }
  } catch {
    // The child process is the only untyped boundary for picker results.
  }
  return { status: "failed", message: t.unavailablePicker };
}
