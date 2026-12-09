import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { build, check } from "@intloom/compiler";
import type { runLoom } from "./run.ts";

const commands = [
  "state",
  "result",
  "history",
  "runs",
  "answer",
  "cancel",
  "resume",
  "kernel",
  "config",
] as const;
export type ClientCommand = (typeof commands)[number] | "open";
type Command = "check" | "build" | "dev" | "run" | ClientCommand;

const usage: Record<ClientCommand, string> = {
  state: "state <runId>",
  result: "result <runId>",
  history: "history <runId>",
  runs: "runs [--active] [--limit N] [--cursor CURSOR]",
  answer:
    "answer <questionId> <answer>  (confirm: /true or /false; choices: stable values; // escapes /)",
  cancel: "cancel <runId>",
  resume: "resume <runId>",
  kernel:
    "kernel <status | start | stop | restart> [--force] [--global-modules-dir DIR]",
  config:
    "config <show [--effective] | set --input-file FILE> [--project DIR] [--loom BUILD_OR_NAME] [--work-dir DIR]",
  open: "<runId | built-directory | project>",
};
function isClientCommand(name: string): name is (typeof commands)[number] {
  return commands.some((command) => command === name);
}

function emptyOption(values: Record<string, unknown>) {
  return Object.keys(values).find(
    (key) => key !== "input" && values[key] === "",
  );
}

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
  if (command === "dev")
    return `Usage: ${name} dev init <new-directory> [--name PACKAGE] [--json]

Create a private standalone Code Loom. The package name defaults to the
directory name. Install its dependencies before running ${name} check or build.
Existing destinations are refused.`;
  if (command === "run")
    return `Usage: ${name} run <built-directory | package[@exact-version]> [options]
       ${name} run --package <name> [--project <directory>] [options]

Submit a Loom to the local Kernel. Prints the accepted Run ID and exits.
Bare names reuse the installed version; a missing package or an explicitly
different version is installed into this Kernel's npm global prefix.

  --input <json>             Input as JSON; defaults to {}
  --input-file <file>        Read JSON input from a file, or - for stdin
  --env <name>               Pass a named environment variable to Code; repeatable
  --work-dir <directory>     Select a standalone Loom's working directory
  --data-dir <directory>     Kernel data directory; defaults to ~/.intloom
  --package <name>           Select an already installed npm Loom without installing
  --project <directory>      Select an enabled project Loom
  --global-modules-dir <dir> Override npm root -g for package discovery
  --json                    Write {"command":"run","runId":"…"}
  --help, -h                Show this help

Examples:
  ${name} run ./my-loom/dist --input '{"nickname":"Ada"}'
  ${name} run ./my-loom/dist --input-file input.json --json
  ${name} run --package @example/my-loom
  ${name} run @example/my-loom@2.0.0

Model credentials use the provider's environment variables. Input is never
inferred from a prompt or a source package. Build source with ${name} build first.
Configure model purposes with ${name} config set --input-file models.json.
Use state to find questions, answer to respond and result to read the Outcome.
Exit codes: 0 accepted, 1 request failed, 2 invalid arguments/input.`;
  if (command && command !== "check" && command !== "build")
    return `Usage: ${name} ${usage[command]} [--data-dir DIR]${command === "open" ? "" : " [--json]"}
${command === "result" ? "Exit codes: 0 completed, 1 failed/cancelled or not found, 3 not ready." : ""}`.trim();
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

Usage: ${name} [loom | project | runId]
       ${name} <command> [arguments]

  check           Validate a Loom without changing dist/
  build           Check and build a distributable package in dist/
  dev init        Create a new standalone Loom source package
  run             Submit a built or installed Loom and print the Run ID
  state / result  Read a Run snapshot or its Outcome
  answer          Answer a question by ID
  runs / history  List Runs newest first or read one Run's history
  cancel / resume Request cancellation or continue an eligible Workflow
  kernel          Inspect, start, stop or restart the local Kernel
  config          Read or replace Kernel settings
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
  let [verb, ...options] = args;
  if (verb === undefined && process.stdin.isTTY && process.stderr.isTTY)
    verb = "open";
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
        command !== "dev" &&
        command !== "run" &&
        !isClientCommand(command))
    )
      return invalid("Expected help followed by a command name.");
    stdout(help(name, version, command));
    return 0;
  }
  if (verb === "dev") {
    try {
      const { values, positionals } = parseArgs({
        args: options,
        allowPositionals: true,
        options: {
          help: { type: "boolean", short: "h" },
          json: { type: "boolean" },
          name: { type: "string" },
        },
      });
      if (values.help) {
        stdout(help(name, version, verb));
        return 0;
      }
      const [operation, target] = positionals;
      if (operation !== "init" || !target || positionals.length !== 2)
        return invalid(
          "Expected dev init <new-directory> [--name PACKAGE].",
          verb,
        );
      const projectDir = resolve(host.cwd, target);
      const packageName = values.name ?? basename(projectDir);
      const { initLoom } = await import("./init.ts");
      const { InputError } = await import("./input.ts");
      try {
        await initLoom(projectDir, packageName, version);
        stdout(
          values.json
            ? JSON.stringify({
                command: "dev init",
                projectDir,
                result: { name: packageName },
              })
            : `Created ${packageName} in ${projectDir}`,
        );
        return 0;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (values.json)
          stdout(
            JSON.stringify({
              command: "dev init",
              projectDir,
              error: {
                code: error instanceof InputError ? "INPUT_ERROR" : "CLI_ERROR",
                message,
              },
            }),
          );
        else stderr(message);
        return error instanceof InputError ? 2 : 1;
      }
    } catch (error) {
      return invalid(
        error instanceof Error ? error.message : String(error),
        verb,
      );
    }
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
        positionals[0] === "" ||
        (positionals.length === 1) === (values.package !== undefined)
      )
        return invalid(
          "Select one built directory, package[@exact-version] or --package <name>.",
          verb,
        );
      const empty = emptyOption(values);
      if (empty) return invalid(`--${empty} requires a nonempty value.`, verb);
      if (values.input !== undefined && values["input-file"] !== undefined)
        return invalid("Use either --input or --input-file.", verb);
      if (
        values.model !== undefined ||
        values["thinking-low-model"] !== undefined ||
        values["thinking-medium-model"] !== undefined ||
        values["thinking-high-model"] !== undefined
      )
        return invalid(
          "This Kernel uses saved model settings. Use config set --input-file FILE (optionally with --loom or --project).",
          verb,
        );
      if (!values.package && values.project !== undefined)
        return invalid("--project requires --package.", verb);
      if (values.project !== undefined && values["work-dir"] !== undefined)
        return invalid(
          "A project Loom uses its project directory; omit --work-dir.",
          verb,
        );
      const path = (value: string) => resolve(host.cwd, value);
      const target =
        positionals[0] === undefined
          ? undefined
          : await (await import("./selection.ts")).loomTarget(
              positionals[0],
              host.cwd,
            );
      if (
        target &&
        "directory" in target &&
        values["global-modules-dir"] !== undefined
      )
        return invalid(
          "--global-modules-dir is for npm package selection.",
          verb,
        );
      try {
        const runtime = await host.loadRuntime();
        return await runtime.runLoom(
          {
            json: values.json ?? false,
            ...(target &&
              ("directory" in target
                ? { directory: target.directory }
                : { acquire: target })),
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
  if (verb !== "check" && verb !== "build") {
    const command = isClientCommand(verb) ? verb : "open";
    if (command === "open" && verb !== "open") options = [verb, ...options];
    try {
      const { values, positionals } = parseArgs({
        args: options,
        allowPositionals: true,
        options: {
          help: { type: "boolean", short: "h" },
          json: { type: "boolean" },
          "data-dir": { type: "string" },
          ...(command === "kernel" &&
            ({
              force: { type: "boolean" },
              "global-modules-dir": { type: "string" },
            } as const)),
          ...(command === "runs" &&
            ({
              limit: { type: "string" },
              cursor: { type: "string" },
              active: { type: "boolean" },
            } as const)),
          ...(command === "config" &&
            ({
              "input-file": { type: "string" },
              effective: { type: "boolean" },
              "work-dir": { type: "string" },
              project: { type: "string" },
              loom: { type: "string" },
            } as const)),
        },
      });
      if (values.help) {
        stdout(help(name, version, command));
        return 0;
      }
      const empty = emptyOption(values);
      if (empty)
        return invalid(`--${empty} requires a nonempty value.`, command);
      const [id = "", ...rest] = positionals;
      if (
        command === "open"
          ? rest.length > 0 || values.json
          : command === "runs"
            ? positionals.length !== 0
            : command === "answer"
              ? !id || rest.length < 1 || rest.length > 2
              : positionals.length !== 1
      )
        return invalid(`Expected ${usage[command]}`, command);
      if (
        command === "kernel" &&
        (!["status", "start", "stop", "restart"].includes(id) ||
          (values.force && id !== "stop" && id !== "restart") ||
          (values["global-modules-dir"] && id !== "start" && id !== "restart"))
      )
        return invalid(`Expected ${usage.kernel}`, command);
      if (
        command === "config" &&
        (!["show", "set"].includes(id) ||
          (id === "set") !== (values["input-file"] !== undefined) ||
          (values.effective && id !== "show") ||
          (values.loom && values.project && !values.effective) ||
          (values["work-dir"] !== undefined &&
            (!values.effective || !values.loom || values.project)))
      )
        return invalid(`Expected ${usage.config}`, command);
      const limit =
        values.limit !== undefined ? Number(values.limit) : undefined;
      if (
        limit !== undefined &&
        (!Number.isInteger(limit) || limit < 1 || limit > 1000)
      )
        return invalid("--limit must be between 1 and 1000.", command);
      const { manage } = await import("./manage.ts");
      return await manage(
        command,
        positionals,
        {
          json: values.json ?? false,
          ...(values["data-dir"] && {
            dataDir: resolve(host.cwd, values["data-dir"]),
          }),
          ...(typeof values["global-modules-dir"] === "string" && {
            globalModulesDir: resolve(host.cwd, values["global-modules-dir"]),
          }),
          ...(typeof values.loom === "string" && {
            loom: values.loom,
          }),
          ...(values.effective && { effective: true }),
          ...(typeof values["work-dir"] === "string" && {
            workDir: resolve(host.cwd, values["work-dir"]),
          }),
          ...(typeof values.project === "string" && {
            project: resolve(host.cwd, values.project),
          }),
          ...(typeof values["input-file"] === "string" && {
            inputFile:
              values["input-file"] === "-"
                ? "-"
                : resolve(host.cwd, values["input-file"]),
          }),
          ...(values.force && { force: true }),
          ...(values.active && { active: true }),
          ...(limit !== undefined && { limit }),
          ...(typeof values.cursor === "string" && { cursor: values.cursor }),
        },
        host,
      );
    } catch (error) {
      return invalid(
        error instanceof Error ? error.message : String(error),
        command,
      );
    }
  }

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
