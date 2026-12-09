import { resolve } from "node:path";
import type { RunHost } from "./io.ts";
import type { LoomErrorData } from "@intloom/kernel";
import type { RunOutcome, RunStateSnapshot } from "@intloom/kernel/protocol";
import { readLoomOutcome } from "@intloom/loom-sdk";

export function explainError(
  error: Pick<LoomErrorData, "info" | "details"> & { cause?: unknown },
  stderr: RunHost["stderr"],
  message: string,
) {
  const cause = error.cause;
  if (
    cause &&
    typeof cause === "object" &&
    "message" in cause &&
    typeof cause.message === "string" &&
    cause.message &&
    cause.message !== message
  )
    stderr(`Cause: ${cause.message}`);
  if (error.info) stderr(error.info);
  const issues = error.details?.issues;
  if (!Array.isArray(issues)) return;
  for (const issue of issues) {
    if (
      !issue ||
      typeof issue !== "object" ||
      typeof issue.message !== "string"
    )
      continue;
    const path = Array.isArray(issue.path) ? issue.path.join(".") : "";
    stderr(`  ${path || "value"}: ${issue.message}`);
  }
}

export function showOutcome(result: RunOutcome, host: RunHost) {
  const business = readLoomOutcome(result.value);
  if (business) {
    host.stdout(business.summary);
    for (const item of business.items ?? []) {
      host.stdout(`${item.label}: ${item.text}`);
      if (item.path)
        host.stdout(`  Location: ${resolve(result.workDir, item.path)}`);
    }
  } else if (result.value !== undefined) {
    host.stdout(
      typeof result.value === "string"
        ? result.value
        : JSON.stringify(result.value, null, 2),
    );
  }
  if (result.error) {
    host.stderr(`${result.status.reason}: ${result.error.message}`);
    explainError(result.error, host.stderr, result.error.message);
  }
  for (const file of result.files)
    host.stderr(
      `Delivered: ${file.path}${file.description ? ` — ${file.description}` : ""}`,
    );
  for (const [name, artifact] of Object.entries(result.outputs.result)) {
    const paths = artifact.type === "files" ? artifact.paths : [artifact.path];
    for (const path of paths) host.stderr(`Output ${name}: ${path}`);
  }
  for (const issue of result.outputs.issues)
    host.stderr(
      `Output incomplete: ${issue.name} (${issue.path}): ${issue.reason}`,
    );
}

export function showState(
  { state }: RunStateSnapshot,
  write: RunHost["stdout"],
) {
  const { status } = state;
  write(
    `${state.runId}: ${status.kind === "ended" ? `ended (${status.reason})` : `open (${state.phase})`}`,
  );
  if (state.interruption) write(`Interrupted: ${state.interruption.reason}`);
  for (const q of state.recordedQuestions ?? state.questions) {
    write(`${q.questionId} [${q.status}] ${q.question.question}`);
    if (q.status !== "pending" && q.status !== "deferred") continue;
    if (q.question.context) write(q.question.context);
    if ("options" in q.question)
      for (const item of q.question.options)
        write(`  ${item.value}: ${item.label}`);
    for (const issue of q.issues) write(`  ${issue.message}`);
  }
}
