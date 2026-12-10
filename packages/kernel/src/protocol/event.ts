import type { AgentFacts, ExeResult } from "../executions/contracts.ts";
import type { RunRecord } from "../runs/contracts.ts";
import type { HistorySummary } from "../runs/history/view.ts";
import { withRunFile, type RunFile, type RunOutcome } from "./outcome.ts";
import type { RunStatus } from "./status.ts";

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
  readonly status: RunStatus;
  /** Includes closed questions. `questions` remains the pending/deferred list. */
  readonly recordedQuestions?: RunRecord["questions"];
  readonly workflow?: Pick<
    NonNullable<RunRecord["workflow"]>,
    "previous" | "current" | "next"
  >;
  readonly elapsedMs?: number;
  readonly conclusion?: ExeResult;
  readonly resultReady: boolean;
  readonly outputStatus?: RunOutcome["outputs"]["status"];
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
  /** Accept one delivery at a time as well as complete `set.files` lists. */
  readonly fileDeltas?: boolean;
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
  readonly file?: RunFile;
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
  if (update.change.file)
    state.files = withRunFile(state.files, update.change.file);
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
