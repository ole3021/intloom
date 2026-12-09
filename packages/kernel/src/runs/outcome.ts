import type { ExeResult } from "../executions/contracts.ts";
import type { RunOutcome } from "../protocol/outcome.ts";
import type { EndedRunStatus, RunStatus } from "../protocol/status.ts";
import type { RunRecord } from "./contracts.ts";

export function runStatus(conclusion: ExeResult["status"]): EndedRunStatus;
export function runStatus(conclusion?: ExeResult["status"]): RunStatus;
export function runStatus(conclusion?: ExeResult["status"]): RunStatus {
  if (conclusion === undefined) return { kind: "open" };
  return {
    kind: "ended",
    reason: conclusion === "succeeded" ? "completed" : conclusion,
  };
}

export function runOutcome(run: RunRecord): RunOutcome | undefined {
  const { result } = run;
  if (!result) return;
  const { runId, execution, files, outputs } = result;
  let value = result.value;
  // Agent and terminal Step records wrap the author's value exactly once.
  if (run.entryKind !== "code" && value !== null && typeof value === "object") {
    if ("data" in value) value = value.data;
    else if (run.entryKind === "workflow" && "error" in value)
      value = value.error;
  }
  return {
    runId,
    workDir: run.workDir,
    status: runStatus(execution.status),
    ...(execution.status !== "succeeded" && { error: execution.error }),
    ...(value !== undefined && { value }),
    files,
    outputs,
  };
}
