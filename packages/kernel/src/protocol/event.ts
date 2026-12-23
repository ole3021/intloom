import type {
  AgentFacts,
  ExecutionConclusion,
} from "../executions/contracts.ts";
import type { DefinitionKind, StepPath } from "@intloom/loom-sdk/framework";
import type { LoomBinding } from "../installations/contracts.ts";
import type { PauseReason, Question, RunPhase } from "../runs/contracts.ts";
import type { HistorySummary } from "../runs/history/view.ts";
import { withRunFile, type RunFile, type RunOutcome } from "./outcome.ts";
import type { RunStatus } from "./status.ts";

export interface ExecutionState {
  readonly stepPath?: StepPath;
  readonly metrics?: NonNullable<AgentFacts["metrics"]>;
  readonly toolCalls?: number;
  readonly executionId: string;
  readonly kind: "code" | "agent";
  readonly createdAt: string;
  readonly completedAt?: string;
  readonly result?: ExecutionConclusion;
  readonly usage?: NonNullable<AgentFacts["usage"]>;
}

export interface RunStateFields {
  readonly resumeReason?: "failure" | "pause" | "answer" | "interruption";
  readonly timing?: {
    readonly executionMs: number;
    readonly waitingMs: number;
    readonly pausedMs: number;
  };
  readonly resumeAbandonedAt?: string;
  readonly phase: RunPhase;
  readonly pause?: PauseReason;
  readonly updatedAt: string;
  readonly questions: readonly Question[];
  readonly files: readonly RunFile[];
  readonly cleanupFailures: readonly {
    readonly path: string;
    readonly message: string;
  }[];
  readonly interruption?: {
    readonly detectedAt: string;
    readonly phase: RunPhase;
    readonly reason: string;
  };
  readonly status: RunStatus;
  /** Includes closed questions. `questions` remains the pending/deferred list. */
  readonly recordedQuestions?: readonly Question[];
  readonly workflow?: {
    readonly stepPath?: StepPath;
    readonly loop?: import("../runs/contracts.ts").LoopPosition;
    readonly label?: string;
    readonly waitingFor?: string;
    readonly previous?: string | undefined;
    readonly current?: string | undefined;
    readonly next: string | null;
  };
  readonly elapsedMs?: number;
  readonly conclusion?: ExecutionConclusion;
  readonly resultReady: boolean;
  readonly outputStatus?: RunOutcome["outputs"]["status"];
}

export interface RunState extends RunStateFields {
  readonly runId: string;
  readonly loom: LoomBinding;
  readonly displayName?: string;
  readonly entryId?: string;
  readonly entryName?: string;
  readonly entryKind: DefinitionKind;
  readonly createdAt: string;
  readonly executions: readonly ExecutionState[];
  readonly agentExecutionCount: number;
  readonly metrics?: NonNullable<AgentFacts["metrics"]> & { toolCalls: number };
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
  readonly set: Partial<
    RunStateFields & Pick<RunState, "agentExecutionCount" | "usage">
  >;
  readonly removed: readonly (
    | "workflow"
    | "elapsedMs"
    | "timing"
    | "resumeReason"
    | "conclusion"
    | "outputStatus"
    | "interruption"
    | "pause"
  )[];
  readonly execution?: ExecutionState;
  readonly file?: RunFile;
  /** Latest value for one question, including answered, skipped or cancelled. */
  readonly question?: Question;
}

export interface RunStateUpdate {
  readonly runId: string;
  readonly revision: number;
  readonly previousCursor: string;
  readonly cursor: string;
  readonly change: RunStateChange;
}

export interface RunStateEvent {
  /** Resume after this fact, including those without a state revision. */
  readonly cursor: string;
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

export function summarizeExecutions(executions: readonly ExecutionState[]) {
  const usage: RunState["usage"] = {};
  let agentExecutionCount = 0;
  const metrics = {
    generations: 0,
    corrections: 0,
    requests: 0,
    toolCalls: 0,
    modelMs: 0,
    incomplete: false,
  };
  for (const execution of executions) {
    if (execution.kind !== "agent") continue;
    agentExecutionCount++;
    metrics.toolCalls += execution.toolCalls ?? 0;
    for (const key of [
      "generations",
      "corrections",
      "requests",
      "modelMs",
    ] as const)
      metrics[key] += execution.metrics?.[key] ?? 0;
    metrics.incomplete ||=
      execution.metrics?.incomplete ??
      execution.usage?.totalTokens === undefined;
    for (const field of [
      "inputTokens",
      "outputTokens",
      "reasoningTokens",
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
  return {
    executions,
    agentExecutionCount,
    usage,
    ...(executions.some((e) => e.metrics || e.toolCalls) && { metrics }),
  };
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
  const question = update.change.question;
  if (question) {
    const all = (state.recordedQuestions ?? state.questions).filter(
      (item) => item.questionId !== question.questionId,
    );
    all.push(question);
    state.recordedQuestions = all;
    state.questions = all.filter(
      (item) => item.status === "pending" || item.status === "deferred",
    );
  }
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
