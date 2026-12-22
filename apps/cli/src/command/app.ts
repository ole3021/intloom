import {
  ArgumentParseError,
  buildApplication,
  buildRouteMap,
  EnumValidationError,
  ExitCode,
  FlagNotFoundError,
  run,
  type StricliProcess,
  text_en,
  UnexpectedFlagError,
  UnexpectedPositionalError,
  UnsatisfiedFlagError,
  UnsatisfiedPositionalError,
} from "@stricli/core";
import { config } from "./config.ts";
import { sourceCommands } from "./developer.ts";
import { kernel } from "./kernel.ts";
import { loom } from "./looms.ts";
import { messages as m } from "./messages.ts";
import { cliName } from "./options.ts";
import { provider } from "./provider.ts";
import { projectCommands, projectInit } from "./project.ts";
import { UsageError, usage } from "./receipt.ts";
import { runCommands } from "./runs.ts";
import { cliVersion, showStatic } from "./static.ts";
import { writeText } from "./terminal.ts";

const root = buildRouteMap({
  routes: {
    init: projectInit("init"),
    project: projectCommands,
    loom,
    ...runCommands,
    provider,
    config,
    kernel,
    dev: buildRouteMap({
      docs: { brief: m.develop },
      routes: sourceCommands("dev"),
    }),
  },
  docs: { brief: m.description },
});

export const registeredCommands = [
  ...root.getAllEntries().map((entry) => entry.name.original),
  "help",
];
// Stricli's default diagnostics include raw values, including answers and input.
function argumentError(error: unknown): UsageError {
  // Asynchronous positional parsers can reject before Stricli wraps the error.
  if (error instanceof UsageError) return error;
  if (error instanceof ArgumentParseError) {
    if (error.exception instanceof UsageError) return error.exception;
    const key = error.externalFlagNameOrPlaceholder;
    const name = /^[A-Z_]+$/.test(key) ? key : `--${key}`;
    return new UsageError(
      (t) =>
        t.invalidValue({
          name,
          expected: [
            "execution",
            "request-id",
            "requestId",
            "QUESTION_ID",
            "RUN_ID",
            "REQUEST_ID",
          ].includes(key)
            ? t.uuid
            : key === "timeout"
              ? t.positiveInteger
              : t.checkValue,
        }),
      { parameter: name },
    );
  }
  if (error instanceof EnumValidationError)
    return new UsageError(
      (t) =>
        t.enumFlag({
          name: error.externalFlagName,
          values: error.values.join(t.listSep),
        }),
      { option: `--${error.externalFlagName}`, values: error.values },
    );
  if (error instanceof UnsatisfiedFlagError)
    return new UsageError(
      (t) => t.missingFlag({ name: error.externalFlagName }),
      { option: `--${error.externalFlagName}` },
    );
  if (error instanceof UnexpectedFlagError)
    return new UsageError((t) => t.onceFlag({ name: error.externalFlagName }), {
      option: `--${error.externalFlagName}`,
    });
  if (error instanceof UnsatisfiedPositionalError)
    return new UsageError(
      (t) => t.missingArgument({ name: error.placeholder }),
      { parameter: error.placeholder },
    );
  if (error instanceof UnexpectedPositionalError)
    return new UsageError(
      (t) => t.tooManyArguments({ count: error.expectedCount }),
      { maximum: error.expectedCount },
    );
  if (error instanceof FlagNotFoundError && error.corrections.length)
    return new UsageError((t) =>
      t.suggestOption({
        options: error.corrections
          .map((option) => `--${option}`)
          .join(` ${t.or} `),
      }),
    );
  return new UsageError((t) => t.invalidOptions);
}

export async function runCommand(args: string[]): Promise<number> {
  const staticCode = showStatic(args);
  if (staticCode !== undefined) return staticCode;
  if (args[0] === "-V") args = ["--version", ...args.slice(1)];
  const separator = args.indexOf("--");
  const flags = separator < 0 ? args : args.slice(0, separator);
  const json = flags.includes("--json") || flags.includes("--json=true");
  if (args[0] === "help") {
    const route = args.slice(1);
    if (
      route.some((word) => !/^[a-z]+$/.test(word)) ||
      route.length > 2 ||
      (route.length === 2 &&
        !["config", "provider", "kernel", "loom", "dev", "project"].includes(
          route[0] ?? "",
        ))
    )
      return usage(
        cliName,
        json,
        new UsageError((t) => t.helpUsage({ name: cliName })),
      );
    args = [...route, "--help"];
  }
  const [verb = "", next = ""] = args;
  if (
    verb === "init" &&
    flags.some((word) => /^--(?:name|usage)(?:=|$)/.test(word))
  )
    return usage(
      "init",
      json,
      new UsageError((t) => t.loomInitHint({ name: cliName })),
    );
  if (verb === "loom" && next === "dev")
    return usage(
      "loom",
      json,
      new UsageError((t) =>
        t.suggestCommand({
          options: ["init", "inspect", "build"]
            .map((subcommand) => `${cliName} loom ${subcommand}`)
            .join(` ${t.or} `),
        }),
      ),
    );
  if (
    next === "init" &&
    ((verb === "loom" &&
      flags.some((word) => /^--project(?:=|$)/.test(word))) ||
      (verb === "dev" && flags.some((word) => /^--usage(?:=|$)/.test(word))))
  )
    return usage(
      `${verb} init`,
      json,
      new UsageError((t) => t.loomUsageHint({ name: cliName })),
    );
  const group = root
    .getAllEntries()
    .find(({ name }) => name.original === verb)?.target;
  if (
    group &&
    "getAllEntries" in group &&
    (args.length === 1 ||
      (args.length === 2 && (next === "--help" || next === "-h")))
  ) {
    const commands = group.getAllEntries().filter((entry) => !entry.hidden);
    const lines = commands.map(
      ({ name, target }) => `  ${name.original.padEnd(10)}${target.brief}`,
    );
    writeText(
      [
        m.groupUsage({ name: cliName, verb }),
        "",
        ...lines,
        "",
        `${m.usage}  ${cliName} help ${verb} ${commands[0]?.name.original}`,
      ].join("\n"),
    );
    return 0;
  }
  const command = !group
    ? cliName
    : "getAllEntries" in group &&
        group.getAllEntries().some(({ name }) => name.original === next)
      ? `${verb} ${next}`
      : verb;
  if (
    verb === "run" &&
    flags.some((word) =>
      /^--(?:thinking-(?:high|medium|low)-)?model(?:=|$)/.test(word),
    )
  )
    return usage("run", json, new UsageError((t) => t.migrateModel));
  let invalid: UsageError | undefined;
  const app = buildApplication(root, {
    name: cliName,
    versionInfo: { currentVersion: cliVersion },
    scanner: {
      allowArgumentEscapeSequence: true,
      caseStyle: "allow-kebab-for-camel",
    },
    documentation: { disableAnsiColor: true },
    localization: {
      text: {
        ...text_en,
        headers: {
          usage: m.usage,
          arguments: m.arguments,
          flags: m.flags,
          commands: m.commands,
          aliases: m.aliases,
        },
        keywords: { default: m.byDefault, separator: m.separator },
        briefs: {
          help: m.help,
          helpAll: m.helpAll,
          version: m.version,
          argumentEscapeSequence: m.escape,
        },
        exceptionWhileParsingArguments(error) {
          invalid ??= argumentError(error);
          return invalid.message;
        },
        noCommandRegisteredForInput({ corrections }) {
          invalid = new UsageError((t) =>
            corrections.length
              ? t.suggestCommand({ options: corrections.join(` ${t.or} `) })
              : t.unknownCommand,
          );
          return invalid.message;
        },
      },
    },
  });
  // The scanner may report several errors. Emit a single receipt for the first.
  let documentation = "";
  const io: StricliProcess = {
    stdout: {
      write(message) {
        // Stricli pads these suffixes by code units, misaligning CJK help.
        documentation += message
          .replace(/ +\[[^\]\n]+ false\]$/gm, "")
          .replace(/ +\[([a-z]+(?:\|[a-z]+)+)\]$/gm, "\n                   $1");
      },
    },
    stderr: {
      write(message) {
        if (!invalid) process.stderr.write(message);
      },
    },
    env: process.env,
  };
  await run(app, args, { process: io });
  const code = Number(io.exitCode ?? 0);
  if (code === ExitCode.UnknownCommand || code === ExitCode.InvalidArgument)
    return usage(
      json && ["config", "provider", "kernel"].includes(verb) ? verb : command,
      json,
      invalid ?? new UsageError((t) => t.invalidArguments),
    );
  if (documentation) {
    if (flags.includes("--version")) process.stdout.write(documentation);
    else writeText(documentation.trimEnd());
  }
  return code < 0 ? 1 : code;
}
