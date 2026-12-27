import type { StricliProcess } from "@stricli/core";
import { command as english } from "../i18n/en/command.ts";
import { loomUpgradeHint, storeIssue } from "../i18n/common.ts";
import { upgradeText } from "./client.ts";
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
  sourceDir?: string;
  submissionId?: string;
  foregroundId?: string;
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
    const runId = format.foregroundId;
    const cancelled = error instanceof PromptCancelled;
    if (runId && (signal.aborted || cancelled)) {
      io.exitCode = report(
        { ...format, mark: "cancelled" },
        command,
        undefined,
        () => [
          m.leftRunning,
          next(m.checkRun, cli(format, "state", runId)),
          next(m.cancelRun, cli(format, "cancel", runId)),
        ],
        signal.reason === "SIGTERM" ? 143 : 130,
        {
          runId,
          requestId: format.submissionId,
          error: {
            code: "CLI_ERROR",
            message: english.interruptedBy({ signal: String(signal.reason) }),
            info: english.leftRunning,
            details: {
              state: cli(format, "state", runId, "--json"),
              cancel: cli(format, "cancel", runId, "--json"),
            },
          },
        },
      );
      return;
    }
    if (!signal.aborted && cancelled) {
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
    if (
      (cause?.details?.reason === "unknown-entry" ||
        cause?.details?.reason === "entry-required") &&
      Array.isArray(cause.details.entries)
    ) {
      const { entries, reason } = cause.details;
      io.exitCode = usage(
        command,
        format.json,
        new UsageError((t) => `${t.requireEntry} ${entries.join(t.listSep)}`, {
          reason,
          entries,
        }),
      );
      return;
    }
    const requestId = format.submissionId;
    const uncertain =
      !runId &&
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
    const kernelUpgrade =
      cause?.details?.reason === "kernel-upgrade-required" &&
      cause instanceof
        (await import("@intloom/kernel/client")).KernelUpgradeRequiredError
        ? cause.plan
        : undefined;
    const store = storeIssue(cause?.details);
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
      } else if (kernelUpgrade) {
        detail = m.upgradeChoice;
        recovery.push(
          ...upgradeText(kernelUpgrade),
          next(m.waitForRuns, cli(format, "kernel", "upgrade", "--wait")),
        );
        if (!kernelUpgrade.busy)
          hint = next(
            m.proceedUpgrade,
            cli(format, "kernel", "upgrade", "--confirm"),
          );
      } else if (store) {
        detail = store;
        if (cause?.details?.reason === "migration-blocked") {
          const { open, resumable } = cause.details;
          if (Array.isArray(open))
            for (const runId of open)
              recovery.push(next(m.view, cli(format, "state", runId)));
          if (Array.isArray(resumable))
            for (const runId of resumable)
              recovery.push(
                next(m.next, cli(format, "resume", runId)),
                next(m.abandon, cli(format, "abandon", runId)),
              );
        }
      } else if (cause?.details?.reason === "upgrade-unsupported") {
        detail = m.restartToUpgrade;
        hint = next(m.next, cli(format, "kernel", "restart"));
      } else if (cause?.details?.reason === "npm-permission") {
        const { name, code, packagesDir } = cause.details;
        detail = `${name}  (${code})  ${m.npmPermission}`;
        recovery.push(
          `${m.installDirectory}  ${packagesDir}`,
          "  npm config get cache",
        );
      } else if (cause?.details?.missingPurposes) {
        hint = next(
          m.missingModelHint,
          cli(format, "config", "show", "--effective", "--loom", "TARGET"),
        );
      } else if (runId) {
        hint = next(m.checkRun, cli(format, "state", runId));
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
        ...(format.sourceDir && { sourceDir: format.sourceDir }),
        ...format.question,
        ...(runId && { runId }),
        ...(requestId && { requestId }),
        error: {
          code: invalid ? "INPUT_ERROR" : "CLI_ERROR",
          message,
          type: cause?.type,
          details: cause?.details,
          info: uncertain
            ? cli(format, "receipt", requestId, "--json")
            : kernelUpgrade
              ? cli(format, "kernel", "upgrade", "--plan", "--json")
              : runId
                ? cli(format, "state", runId, "--json")
                : (upgrade?.command ?? cause?.info),
        },
      }),
    );
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}
