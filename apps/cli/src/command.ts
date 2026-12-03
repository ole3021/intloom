import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type { build, check } from "@intloom/compiler";
import type { runLoom } from "./run.ts";

type Command = "check" | "build" | "run";

interface CommandHost {
  readonly name: string;
  readonly version: string;
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly prompt?: (text: string) => void;
  readonly loadCompiler: () => Promise<{
    check: typeof check;
    build: typeof build;
  }>;
  readonly loadRuntime: () => Promise<{ runLoom: typeof runLoom }>;
}

function help(name: string, version: string, command?: Command) {
  if (command === "run")
    return `Usage: ${name} run <built-directory> [options]
       ${name} run --package <name> [--project <directory>] [options]

Run a built Loom through Kernel. Code-only Looms need no model.

  --input <json>             Input as JSON; defaults to {}
  --input-file <file>        Read JSON input from a file, or - for stdin
  --model <provider/model>   Override the default model for this Run
  --thinking-low-model <id>  Override the low-thinking purpose model
  --thinking-medium-model <id>
                            Override the medium-thinking purpose model
  --thinking-high-model <id> Override the high-thinking purpose model
  --env <name>               Pass a named environment variable to Code; repeatable
  --work-dir <directory>     Select a standalone Loom's working directory
  --data-dir <directory>     Kernel data directory; defaults to ~/.intloom
  --package <name>           Select an installed npm Loom
  --project <directory>      Select an enabled project Loom
  --global-modules-dir <dir> Override npm root -g for package discovery
  --json                    Write the complete Run result as JSON
  --help, -h                Show this help

Examples:
  ${name} run ./my-loom/dist --input '{"nickname":"Ada"}'
  ${name} run ./my-loom/dist --input-file input.json --json
  ${name} run --package @example/my-loom

Model credentials use the provider's environment variables. Input is never
inferred from a prompt or a source package. Build source with ${name} build first.
Model options select purpose models; they do not change an Agent's thinking level.
Unspecified purposes use saved settings; thinking purposes do not fall back to default.
Questions require an interactive terminal. Ctrl-C cancels and waits for cleanup.
Exit codes: 0 success, 1 failed or incomplete, 2 invalid arguments/input,
130 interrupted by Ctrl-C, 143 terminated by SIGTERM.`;
  if (command)
    return `Usage: ${name} ${command} [directory] [--json]

${command === "check" ? "Validate a Loom without changing dist/." : "Check and build a distributable npm package in dist/."}
The directory defaults to the current working directory.

  --json       Write the Compiler result as JSON
  --help, -h   Show this help
  --           Treat remaining arguments as a directory

Examples:
  ${name} ${command}
  ${name} ${command} ./my-loom --json

Exit codes: 0 success, 1 check/build failure, 2 invalid arguments.`;
  return `${name} ${version} — Loom authoring and execution

Usage: ${name} <check | build | run> [arguments]

  check           Validate a Loom without changing dist/
  build           Check and build a distributable package in dist/
  run             Run a built or installed Loom through Kernel
  help [command]  Show general or command help
  --help, -h      Show this help
  --version, -V   Show the package version

Run ${name} help <command> for command options.
Build output can be installed as an npm package.`;
}

export async function runCommand(
  args: readonly string[],
  host: CommandHost,
): Promise<number> {
  const { name, version, stdout, stderr } = host;
  const invalid = (message: string, command?: Command) => {
    stderr(
      `${message}\nRun ${name} ${command ? `${command} ` : ""}--help for usage.`,
    );
    return 2;
  };
  const [verb, ...options] = args;
  if (verb === undefined || verb === "--help" || verb === "-h") {
    if (options.length) return invalid("Help does not accept extra arguments.");
    stdout(help(name, version));
    return 0;
  }
  if (verb === "--version" || verb === "-V") {
    if (options.length)
      return invalid("Version does not accept extra arguments.");
    stdout(version);
    return 0;
  }
  if (verb === "help") {
    const [command] = options;
    if (
      options.length > 1 ||
      (command !== undefined &&
        command !== "check" &&
        command !== "build" &&
        command !== "run")
    )
      return invalid("Expected help, help check, help build, or help run.");
    stdout(help(name, version, command));
    return 0;
  }
  if (verb === "run") {
    try {
      const parsed = parseArgs({
        args: options,
        allowPositionals: true,
        options: {
          help: { type: "boolean", short: "h" },
          json: { type: "boolean" },
          input: { type: "string" },
          "input-file": { type: "string" },
          model: { type: "string" },
          "thinking-low-model": { type: "string" },
          "thinking-medium-model": { type: "string" },
          "thinking-high-model": { type: "string" },
          env: { type: "string", multiple: true },
          "work-dir": { type: "string" },
          "data-dir": { type: "string" },
          package: { type: "string" },
          project: { type: "string" },
          "global-modules-dir": { type: "string" },
        },
      });
      const { values, positionals } = parsed;
      if (values.help) {
        stdout(help(name, version, verb));
        return 0;
      }
      if (
        positionals.length > 1 ||
        (positionals.length === 1) === (values.package !== undefined)
      )
        return invalid(
          "Select one built directory or use --package <name>.",
          verb,
        );
      if (values.input !== undefined && values["input-file"] !== undefined)
        return invalid("Use either --input or --input-file.", verb);
      if (
        !values.package &&
        (values.project !== undefined ||
          values["global-modules-dir"] !== undefined)
      )
        return invalid(
          "--project and --global-modules-dir require --package.",
          verb,
        );
      if (values.project !== undefined && values["work-dir"] !== undefined)
        return invalid(
          "A project Loom uses its project directory; omit --work-dir.",
          verb,
        );
      const path = (value: string) => resolve(host.cwd, value);
      try {
        const runtime = await host.loadRuntime();
        return await runtime.runLoom(
          {
            json: values.json ?? false,
            ...(positionals[0] !== undefined && {
              directory: path(positionals[0]),
            }),
            ...(values.package !== undefined && {
              packageName: values.package,
            }),
            ...(values.project !== undefined && {
              projectDir: path(values.project),
            }),
            ...(values["global-modules-dir"] !== undefined && {
              globalModulesDir: path(values["global-modules-dir"]),
            }),
            ...(values.input !== undefined && { input: values.input }),
            ...(values["input-file"] !== undefined && {
              inputFile:
                values["input-file"] === "-" ? "-" : path(values["input-file"]),
            }),
            ...(values["work-dir"] !== undefined && {
              workDir: path(values["work-dir"]),
            }),
            ...(values["data-dir"] !== undefined && {
              dataDir: path(values["data-dir"]),
            }),
            ...(values.model !== undefined && { model: values.model }),
            ...(values["thinking-low-model"] !== undefined && {
              thinkingLowModel: values["thinking-low-model"],
            }),
            ...(values["thinking-medium-model"] !== undefined && {
              thinkingMediumModel: values["thinking-medium-model"],
            }),
            ...(values["thinking-high-model"] !== undefined && {
              thinkingHighModel: values["thinking-high-model"],
            }),
            ...(values.env !== undefined && { env: values.env }),
          },
          { stdout, stderr, ...(host.prompt && { prompt: host.prompt }) },
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (values.json)
          stdout(
            JSON.stringify({
              command: "run",
              error: { code: "CLI_ERROR", message },
            }),
          );
        else stderr(`${name}: ${message}`);
        return 1;
      }
    } catch (error) {
      return invalid(
        error instanceof Error ? error.message : String(error),
        verb,
      );
    }
  }
  if (verb !== "check" && verb !== "build")
    return invalid(`Unsupported command '${verb}'.`);

  let directory: string | undefined;
  let json = false;
  let showHelp = false;
  let positional = false;
  for (const option of options) {
    if (!positional && option === "--") {
      positional = true;
    } else if (!positional && option === "--json") {
      json = true;
    } else if (!positional && (option === "--help" || option === "-h")) {
      showHelp = true;
    } else if (!positional && option.startsWith("-")) {
      return invalid(`Unknown option '${option}'.`, verb);
    } else if (directory !== undefined) {
      return invalid("Expected at most one directory.", verb);
    } else {
      directory = option;
    }
  }
  if (showHelp) {
    stdout(help(name, version, verb));
    return 0;
  }
  const projectDir = resolve(host.cwd, directory ?? ".");
  try {
    const compiler = await host.loadCompiler();
    const result = await compiler[verb](projectDir);
    if (json) {
      stdout(JSON.stringify({ command: verb, projectDir, result }));
    } else if ("issues" in result) {
      for (const issue of result.issues) {
        const location = [
          issue.file === undefined
            ? undefined
            : resolve(projectDir, issue.file),
          issue.line,
          issue.column,
        ]
          .filter((value) => value !== undefined)
          .join(":");
        const path = issue.path?.length ? ` (${issue.path.join(".")})` : "";
        stderr(
          `${location ? `${location}: ` : ""}${issue.code}${path}: ${issue.message}`,
        );
        if (issue.suggestion) stderr(`Hint: ${issue.suggestion}`);
      }
    } else {
      stdout(
        "built" in result
          ? `Built ${result.outputDir}`
          : `Checked ${projectDir}`,
      );
    }
    return "issues" in result ? 1 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json)
      stdout(
        JSON.stringify({
          command: verb,
          projectDir,
          error: { code: "CLI_ERROR", message },
        }),
      );
    else stderr(`${name}: ${message}`);
    return 1;
  }
}
