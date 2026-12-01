import type { AgentFacts, ExecutionResult } from "../executions/contracts.ts";
import type { RunRecord } from "./contracts.ts";
import type { RunResult } from "./result.ts";

export interface RunExecutionState {
  readonly executionId: string;
  readonly kind: "code" | "agent";
  readonly createdAt: string;
  readonly completedAt?: string;
  readonly result?: ExecutionResult;
  readonly usage?: NonNullable<AgentFacts["usage"]>;
}

export interface RunStateFields
  extends Pick<
    RunRecord,
    | "phase"
    | "updatedAt"
    | "interactions"
    | "files"
    | "cleanupFailures"
    | "interruption"
  > {
  readonly workflow?: Pick<
    NonNullable<RunRecord["workflow"]>,
    "previous" | "current" | "next"
  >;
  readonly elapsedMs?: number;
  readonly conclusion?: ExecutionResult;
  readonly resultReady: boolean;
  readonly outputStatus?: RunResult["outputs"]["status"];
}

export interface RunState
  extends RunStateFields,
    Pick<RunRecord, "runId" | "loom" | "entryKind" | "createdAt"> {
  readonly executions: readonly RunExecutionState[];
  readonly agentExecutions: number;
  readonly usage: Partial<
    Record<
      keyof NonNullable<AgentFacts["usage"]>,
      { readonly known: number; readonly reportedBy: number }
    >
  >;
}

export interface RunStateSnapshot {
  readonly state: RunState;
  readonly revision: number;
  readonly cursor: string;
}

export interface ObserveRunStateOptions {
  readonly cursor: string;
  readonly signal?: AbortSignal;
}

export interface RunStateChange {
  readonly set: Partial<RunStateFields>;
  readonly removed: readonly (
    | "workflow"
    | "elapsedMs"
    | "conclusion"
    | "outputStatus"
    | "interruption"
  )[];
  readonly execution?: RunExecutionState;
}

export interface RunStateUpdate {
  readonly runId: string;
  readonly revision: number;
  readonly previousCursor: string;
  readonly cursor: string;
  readonly change: RunStateChange;
}

export class RunStateGapError extends Error {
  override readonly name = "RunStateGapError";
  constructor(readonly runId: string) {
    super(
      `Run state updates are not continuous for ${runId}; read a fresh snapshot`,
    );
  }
}

export function summarizeExecutions(executions: readonly RunExecutionState[]) {
  const usage: RunState["usage"] = {};
  let agentExecutions = 0;
  for (const execution of executions) {
    if (execution.kind !== "agent") continue;
    agentExecutions++;
    for (const field of [
      "inputTokens",
      "outputTokens",
      "totalTokens",
    ] as const) {
      const count = execution.usage?.[field];
      if (count === undefined) continue;
      const previous = usage[field];
      usage[field] = {
        known: (previous?.known ?? 0) + count,
        reportedBy: (previous?.reportedBy ?? 0) + 1,
      };
    }
  }
  return { executions, agentExecutions, usage };
}

export function applyRunStateUpdate(
  snapshot: RunStateSnapshot,
  update: RunStateUpdate,
): RunStateSnapshot {
  if (update.runId !== snapshot.state.runId)
    throw new Error("State update belongs to another Run");
  if (update.revision <= snapshot.revision) return snapshot;
  if (
    update.revision !== snapshot.revision + 1 ||
    update.previousCursor !== snapshot.cursor
  )
    throw new RunStateGapError(update.runId);
  const state = { ...snapshot.state, ...update.change.set };
  for (const key of update.change.removed) delete state[key];
  const execution = update.change.execution;
  if (execution) {
    const executions = [...state.executions];
    const index = executions.findIndex(
      (item) => item.executionId === execution.executionId,
    );
    if (index < 0) executions.push(execution);
    else executions[index] = execution;
    Object.assign(state, summarizeExecutions(executions));
  }
  return { state, revision: update.revision, cursor: update.cursor };
}
