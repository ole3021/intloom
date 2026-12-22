import { rm } from "node:fs/promises";
import type { KernelData } from "../data.ts";
import type {
  ExecutionResult,
  ExecutionConclusion,
} from "../executions/contracts.ts";
import { errorMessage } from "../executions/process/protocol.ts";
import { LoomError, toErrorData } from "../errors.ts";
import type { CleanupFailure } from "../tools/fs.ts";
import { canContinue, type RunRecord } from "./contracts.ts";
import type { RunRecords } from "./records.ts";
import { collectOutputs } from "./outputs.ts";
import type { RunResult } from "./result.ts";

export async function finalizeInterrupted(
  data: KernelData,
  records: RunRecords,
  run: RunRecord,
) {
  const outputs = run.declaredOutputs;
  if (run.entryKind === "code" && outputs === undefined)
    throw new LoomError(
      "load",
      "The original Code output declaration was not recorded",
      {
        details: { runId: run.runId, stage: "finalization" },
      },
    );
  // An Execution is the delivery only for an entry without an output adapter.
  let delivered: ExecutionResult | undefined;
  if (run.entryOutput === undefined && run.entryExecutionId)
    delivered = (await data.getExecution(run.entryExecutionId))?.completion;
  else if (run.entryOutput !== "pending") delivered = run.entryOutput;
  const reason = records.cancellationReason(run);
  const workflow = run.workflow;
  const committed =
    workflow?.next === null &&
    !workflow.exhausted &&
    workflow.returned !== undefined;
  const conclusion: ExecutionConclusion =
    reason !== undefined
      ? {
          status: "cancelled",
          error: toErrorData(new LoomError("cancelled", reason)),
        }
      : (delivered?.result ??
        (committed
          ? { status: "succeeded" }
          : {
              status: "failed",
              error: toErrorData(
                new LoomError(
                  "internal",
                  run.interruption?.reason ?? "Run interrupted",
                ),
              ),
            }));
  return finalizeRun(data, records, run.runId, {
    declaredOutputs: outputs,
    completion:
      conclusion.status === "succeeded" && delivered
        ? delivered
        : { result: conclusion },
    failures: run.cleanupFailures,
  });
}

export async function finishPause(
  data: KernelData,
  records: RunRecords,
  runId: string,
  failures: readonly CleanupFailure[] = [],
) {
  if (records.processStatus(runId) !== "stopped")
    throw new LoomError(
      "execution",
      "Cannot verify that the previous Workflow processes have stopped",
      {
        details: { runId },
      },
    );
  await closeAttempt(
    data,
    records,
    runId,
    {
      status: "cancelled",
      error: toErrorData(new LoomError("cancelled", "Workflow paused")),
    },
    true,
  );
  const run = records.progress(runId);
  if (run.phase !== "pausing" || !run.pause) return;
  records.update(
    runId,
    {
      type: "phase",
      data: { phase: "paused", pause: run.pause },
    },
    { cleanupFailures: [...run.cleanupFailures, ...failures] },
  );
}

export async function finalizeRun(
  data: KernelData,
  records: RunRecords,
  runId: string,
  {
    declaredOutputs,
    completion,
    failures,
    activeExecutionId,
  }: {
    declaredOutputs: RunRecord["declaredOutputs"];
    completion: ExecutionResult;
    failures: readonly CleanupFailure[];
    activeExecutionId?: string | undefined;
  },
): Promise<RunResult> {
  const run = records.require(runId);
  const cleanupFailures = [...failures];
  const { result: conclusion, value: rawValue } = completion;
  records.update(
    runId,
    { type: "phase", data: { phase: "finalizing" } },
    run.entryOutput === "pending"
      ? {
          entryOutput: {
            result: conclusion,
            ...(rawValue === undefined ? {} : { value: rawValue }),
          },
        }
      : undefined,
  );
  if (activeExecutionId)
    records.completeExecution(runId, activeExecutionId, completion);
  if (conclusion.status !== "failed" || !canContinue(run))
    try {
      await rm(run.tempDir, { recursive: true, force: true });
    } catch (error) {
      cleanupFailures.push({ path: run.tempDir, message: errorMessage(error) });
    }
  const execution: ExecutionConclusion =
    conclusion.status === "succeeded" && cleanupFailures.length
      ? {
          status: "failed",
          error: toErrorData(
            new LoomError("internal", "Run finalization failed", {
              details: { stage: "cleanup" },
            }),
          ),
        }
      : conclusion;
  await closeAttempt(data, records, runId, execution, false);
  const workflow = run.workflow;
  const terminal =
    workflow?.next === null && !workflow.exhausted
      ? workflow.returned
      : undefined;
  const value =
    run.entryKind === "code"
      ? rawValue
      : run.entryKind === "agent"
        ? conclusion.status === "succeeded" && rawValue !== undefined
          ? { data: rawValue }
          : undefined
        : terminal;
  const result = {
    ...(await collectOutputs(run, declaredOutputs, execution, data.dataDir)),
    ...(value === undefined ? {} : { value }),
  };
  records.update(
    runId,
    { type: "finished", data: result },
    { cleanupFailures },
  );
  return result;
}

async function closeAttempt(
  data: KernelData,
  records: RunRecords,
  runId: string,
  execution: ExecutionConclusion,
  pausing: boolean,
) {
  let cursor: string | undefined;
  do {
    const page = await data.listExecutions({
      runId,
      mode: "run",
      ...(cursor ? { cursor } : {}),
    });
    for (const record of page.entries) {
      if (!record.completion) {
        const unfinished: ExecutionResult = {
          result:
            execution.status === "succeeded"
              ? {
                  status: "failed",
                  error: toErrorData(
                    new LoomError(
                      "internal",
                      "Execution process exited before recording completion",
                    ),
                  ),
                }
              : execution,
        };
        records.completeExecution(runId, record.executionId, unfinished);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  const run = records.require(runId, "state");
  for (const question of run.questions) {
    if (pausing && question.origin === "workflow") continue;
    if (question.status === "pending" || question.status === "deferred")
      records.question(runId, {
        ...question,
        status: "cancelled",
        updatedAt: new Date().toISOString(),
      });
  }
  const workflow = run.workflow;
  if (
    workflow?.current &&
    execution.status !== "succeeded" &&
    !(pausing && workflow.waitingFor)
  )
    records.stopCurrentStep(runId, execution);
}
