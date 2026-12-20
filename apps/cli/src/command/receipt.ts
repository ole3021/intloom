import type { StricliProcess } from "@stricli/core";
import { command as english } from "../i18n/en/command.ts";
import { loomUpgradeHint } from "../i18n/common.ts";
import { InputError } from "../input.ts";
import {
  CommandInputError,
  diagnostic,
  errorText,
  UsageError,
} from "./errors.ts";
import { messages as m } from "./messages.ts";
import { type Common, cli, cliName } from "./options.ts";
import { PromptCancelled } from "./prompts.ts";
import {
  type Line,
  type Mark,
  type Message,
  action as next,
  writeText,
} from "./terminal.ts";

export { UsageError };
export type Format = Common & {
  mark?: Mark;
  projectDir?: string;
  submissionId?: string;
  question?: { runId: string; questionId: string };
};

export function report(
  format: Format,
  command: string,
  value: unknown,
  text: () => Message,
  code = 0,
  extra?: Record<string, unknown>,
) {
  if (format.json)
    console.log(JSON.stringify({ command, ...extra, result: value }));
  else writeText(text(), code, format.mark);
  return code;
}

export function usage(command: string, json: boolean, error: UsageError) {
  if (json) {
    console.log(
      JSON.stringify({
        command,
        error: {
          code: "USAGE_ERROR",
          message: error.message,
          details: error.details,
        },
      }),
    );
  } else {
    writeText(
      [
        `${m.invalid}  ${error.localizedMessage}`,
        next(
          m.usage,
          `${cliName} ${command === cliName ? "" : `${command} `}--help`,
        ),
      ],
      2,
    );
  }
  return 2;
}

export async function perform(
  io: StricliProcess,
  command: string,
  format: Format,
  action: (signal: AbortSignal) => Promise<number>,
) {
  const controller = new AbortController();
  const interrupt = () => controller.abort("SIGINT");
  const terminate = () => controller.abort("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", terminate);
  try {
    io.exitCode = await action(controller.signal);
  } catch (error) {
    const { signal } = controller;
    if (!signal.aborted && error instanceof PromptCancelled) {
      writeText(m.cancelledInput, 130, "cancelled");
      io.exitCode = 130;
      return;
    }
    if (!signal.aborted && error instanceof UsageError) {
      io.exitCode = usage(command, format.json, error);
      return;
    }
    const message = signal.aborted
      ? (format.json ? english : m).interruptedBy({
          signal: String(signal.reason),
        })
      : diagnostic(error, format.json);
    const invalid =
      error instanceof InputError || error instanceof CommandInputError;
    io.exitCode = signal.aborted
      ? signal.reason === "SIGTERM"
        ? 143
        : 130
      : invalid
        ? 2
        : 1;
    const cause =
      !signal.aborted &&
      !invalid &&
      error instanceof (await import("@intloom/kernel/protocol")).LoomError
        ? error
        : undefined;
    const requestId = format.submissionId;
    const uncertain =
      requestId &&
      (signal.aborted ||
        error instanceof
          (await import("@intloom/kernel/client")).SubmissionUnknownError);
    const duplicate =
      requestId &&
      cause?.details?.requestId === requestId &&
      typeof cause.details.runId === "string"
        ? cause.details.runId
        : undefined;
    const upgrade = loomUpgradeHint(cause?.details, format.dataDir);
    if (!format.json) {
      let detail = cause ? errorText(cause) : message;
      let hint: Line | undefined;
      const recovery: Line[] = [];
      if (uncertain) {
        detail = m.submissionUnknown;
        hint = next(m.checkReceipt, cli(format, "receipt", requestId));
      } else if (duplicate) {
        detail = m.duplicateRequest;
        hint = next(m.next, cli(format, "state", duplicate));
      } else if (invalid && format.question) {
        hint = next(
          m.answerAgain,
          cli(format, "answer", format.question.questionId),
        );
      } else if (upgrade) {
        detail = upgrade.message;
        hint = next(m.next, upgrade.command);
      } else if (cause?.details?.reason === "upgrade-unsupported") {
        detail = m.restartToUpgrade;
        hint = next(m.next, cli(format, "kernel", "restart"));
      } else if (cause?.details?.reason === "npm-permission") {
        const { name, code, globalModulesDir } = cause.details;
        detail = `${name}  (${code})  ${m.npmPermission}`;
        recovery.push(
          `${m.npmDirectory}  ${globalModulesDir}`,
          "  npm root -g",
          m.npmRecovery,
          next(m.viewRuns, cli(format, "runs", "--active")),
          next(m.next, cli(format, "kernel", "stop")),
          `${m.afterStop}  export npm_config_prefix="$HOME/.local"`,
          next(m.next, cli(format, "kernel", "start")),
          m.retry,
        );
      } else if (cause?.details?.missingModels) {
        hint = next(
          m.missingModelHint,
          cli(format, "config", "show", "--effective", "--loom", "TARGET"),
        );
      }
      writeText(
        [`${command}  ${detail}`, ...recovery, ...(hint ? [hint] : [])],
        io.exitCode,
        signal.aborted
          ? "cancelled"
          : invalid && format.question
            ? "invalid"
            : undefined,
      );
      return;
    }
    console.log(
      JSON.stringify({
        command,
        ...(format.projectDir && { projectDir: format.projectDir }),
        ...format.question,
        ...(requestId && { requestId }),
        error: {
          code: invalid ? "INPUT_ERROR" : "CLI_ERROR",
          message,
          type: cause?.type,
          details: cause?.details,
          info: uncertain
            ? cli(format, "receipt", requestId, "--json")
            : (upgrade?.command ?? cause?.info),
        },
      }),
    );
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}
