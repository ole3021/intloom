import type { AgentFacts, ExeResult } from "../../executions/contracts.ts";
import type { RunRecord } from "../contracts.ts";
import type { RunResult } from "../result.ts";
import type { HistorySummary } from "../history/view.ts";

export interface ExeState {
  readonly exeId: string;
  readonly kind: "code" | "agent";
  readonly createdAt: string;
  readonly completedAt?: string;
  readonly result?: ExeResult;
  readonly usage?: NonNullable<AgentFacts["usage"]>;
}

export interface RunStateFields
  extends Pick<
    RunRecord,
    | "phase"
    | "updatedAt"
    | "questions"
    | "files"
    | "cleanupFailures"
    | "interruption"
  > {
  readonly workflow?: Pick<
    NonNullable<RunRecord["workflow"]>,
    "previous" | "current" | "next"
  >;
  readonly elapsedMs?: number;
  readonly conclusion?: ExeResult;
  readonly resultReady: boolean;
  readonly outputStatus?: RunResult["outputs"]["status"];
}

export interface RunState
  extends RunStateFields,
    Pick<RunRecord, "runId" | "loom" | "entryKind" | "createdAt"> {
  readonly exes: readonly ExeState[];
  readonly agentExes: number;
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

export interface SubscribeRunStateOptions {
  readonly cursor: string;
  readonly signal?: AbortSignal;
}

export interface RunStateChange {
  readonly set: Partial<RunStateFields & Pick<RunState, "agentExes" | "usage">>;
  readonly removed: readonly (
    | "workflow"
    | "elapsedMs"
    | "conclusion"
    | "outputStatus"
    | "interruption"
  )[];
  readonly exe?: ExeState;
}

export interface RunStateUpdate {
  readonly runId: string;
  readonly revision: number;
  readonly previousCursor: string;
  readonly cursor: string;
  readonly change: RunStateChange;
}

export interface RunStateEvent {
  readonly entry: HistorySummary;
  readonly updateState?: RunStateUpdate;
}

export class RunStateGapError extends Error {
  override readonly name = "RunStateGapError";
  constructor(readonly runId: string) {
    super(
      `Run state updates are not continuous for ${runId}; read a fresh snapshot`,
    );
  }
}

export function summarizeExes(exes: readonly ExeState[]) {
  const usage: RunState["usage"] = {};
  let agentExes = 0;
  for (const exe of exes) {
    if (exe.kind !== "agent") continue;
    agentExes++;
    for (const field of [
      "inputTokens",
      "outputTokens",
      "totalTokens",
    ] as const) {
      const count = exe.usage?.[field];
      if (count === undefined) continue;
      const previous = usage[field];
      usage[field] = {
        known: (previous?.known ?? 0) + count,
        reportedBy: (previous?.reportedBy ?? 0) + 1,
      };
    }
  }
  return { exes, agentExes, usage };
}

export function mergeRunStateUpdate(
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
  const exe = update.change.exe;
  if (exe) {
    const exes = [...state.exes];
    const index = exes.findIndex((item) => item.exeId === exe.exeId);
    if (index < 0) exes.push(exe);
    else exes[index] = exe;
    state.exes = exes;
  }
  return { state, revision: update.revision, cursor: update.cursor };
}
