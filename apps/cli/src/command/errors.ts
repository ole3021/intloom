import type { LoomError, LoomErrorData } from "@intloom/kernel/protocol";
import {
  busyMessage,
  common,
  describeError,
  projectIssue,
} from "../i18n/common.ts";
import {
  type CommandMessages,
  command as english,
} from "../i18n/en/command.ts";
import { DestinationExists } from "../init.ts";
import { InputError } from "../input.ts";
import { messages } from "./messages.ts";

export class UsageError extends Error {
  readonly details?: Record<string, unknown>;
  readonly localizedMessage: string;
  constructor(
    describe: (text: CommandMessages) => string,
    details?: Record<string, unknown>,
  ) {
    super(describe(english));
    if (details) this.details = details;
    this.localizedMessage = describe(messages);
  }
}

export class CommandInputError extends Error {
  readonly localizedMessage: string;
  constructor(describe: (text: CommandMessages) => string) {
    super(describe(english));
    this.localizedMessage = describe(messages);
  }
}

export function diagnostic(error: unknown, json: boolean) {
  const text = json ? english : messages;
  if (error instanceof DestinationExists)
    return `${text.destinationExists}  ${error.message}`;
  if (error instanceof InputError) {
    const message = text[error.reason];
    if (!error.field) return message;
    if (error.reason === "missingEnv") return `${message}  ${error.field}`;
    return `${text.question} ${error.field}  ${message}`;
  }
  return json && error instanceof Error ? error.message : describeError(error);
}

export function errorText(error: LoomErrorData | LoomError) {
  const { message, cause, info, details } = error;
  const project = projectIssue(details);
  if (project) return project;
  const lines = [busyMessage(details) ?? message];
  // Only show the recorded message. A local exception can carry a stack and extra input.
  if (
    cause &&
    typeof cause === "object" &&
    "message" in cause &&
    typeof cause.message === "string"
  ) {
    const reason = cause.message.split(/\r?\n/, 1)[0];
    if (reason && reason !== "[" && reason !== message)
      lines.push(`${common.cause} ${reason}`);
  }
  if (
    Array.isArray(details?.steps) &&
    details.steps.length &&
    details.steps.every((s) => typeof s === "string")
  )
    lines.push(`  ${messages.step}  ${details.steps.join(messages.listSep)}`);
  if (Array.isArray(details?.invalid)) {
    for (const entry of details.invalid) {
      if (
        entry &&
        typeof entry === "object" &&
        "issue" in entry &&
        (entry.issue === "unsupported_effort" ||
          entry.issue === "unsupported_adapter") &&
        "target" in entry &&
        typeof entry.target === "string" &&
        "value" in entry &&
        typeof entry.value === "string" &&
        "choices" in entry &&
        Array.isArray(entry.choices) &&
        entry.choices.every((c: unknown) => typeof c === "string")
      ) {
        lines.push(
          `  ${entry.target}  ${entry.value}  ${messages.effort.supported}  ${[...entry.choices, "@service"].join(messages.listSep)}`,
        );
      }
    }
  }
  if (info) lines.push(info);
  if (Array.isArray(details?.issues)) {
    for (const issue of details.issues) {
      if (
        issue &&
        typeof issue === "object" &&
        "message" in issue &&
        typeof issue.message === "string"
      ) {
        const path =
          "path" in issue && Array.isArray(issue.path)
            ? issue.path.join(".")
            : "";
        lines.push(`  ${path || "value"}: ${issue.message}`);
      }
    }
  }
  return lines.join("\n");
}
