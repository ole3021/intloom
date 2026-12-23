import { runEffortSchema, type RunEffort } from "../protocol/effort.ts";
import {
  absolutePathSchema,
  askInputSchema,
  entryIdSchema,
  loomIdSchema,
  stepPathSchema,
  type StepPath,
  type AskSubmission,
  type CompiledEntry,
  type DefinitionKind,
  type JsonValue,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import {
  pageOptionsSchema,
  type Page,
  type PageOptions,
} from "../persistence/pagination.ts";
import type { CleanupFailure } from "../tools/fs.ts";
import type {
  AcceptedAnswer,
  PendingQuestion,
  SubmissionResult,
} from "../tools/interactions.ts";
import {
  localBuildBindingSchema,
  namedLoomBindingSchema,
  type LoomBinding,
} from "../installations/contracts.ts";
import type { RunFile, RunResult } from "./result.ts";
import type { RunStatus } from "../protocol/status.ts";
import type { EffectiveModels, WorkDirectoryChoice } from "../settings.ts";
import type {
  AgentFacts,
  ExecutionConclusion,
} from "../executions/contracts.ts";
import { loomErrorDataSchema } from "../errors.ts";

export const runIdSchema = z.uuid();
export const runPhaseSchema = z.enum([
  "preparing",
  "running",
  "pausing",
  "paused",
  "cancelling",
  "finalizing",
  "finished",
]);
export type RunPhase = z.infer<typeof runPhaseSchema>;
export const pauseReasonSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("user") }),
  z.strictObject({ type: z.literal("upgrade"), upgradeId: z.uuid() }),
]);
export type PauseReason = z.infer<typeof pauseReasonSchema>;
export const environmentSchema = z.record(
  z
    .string()
    .min(1)
    .refine((key) => !/[=\0]/.test(key)),
  z.string().refine((value) => !value.includes("\0")),
);
const inputResourcesSchema = z.strictObject({
  files: z.array(absolutePathSchema).readonly().optional(),
  folders: z.array(absolutePathSchema).readonly().optional(),
});
export type InputResources = z.infer<typeof inputResourcesSchema>;

export const startRunSchema = z.strictObject({
  entryId: z.string().min(1).optional(),
  reasoningEffort: runEffortSchema.optional(),
  requestId: z.uuid().optional(),
  loom: z.union([localBuildBindingSchema, namedLoomBindingSchema]),
  input: z.unknown(),
  inputResources: inputResourcesSchema.optional(),
  workDir: z.string().min(1).optional(),
  env: environmentSchema.optional(),
});
export type StartRunInput = Omit<z.infer<typeof startRunSchema>, "input"> & {
  readonly input: JsonValue;
};

export const loopPositionSchema = z.strictObject({
  finished: z.literal(true).optional(),
  name: z.string(),
  label: z.string().optional(),
  index: z.int().nonnegative(),
  completed: z.int().nonnegative(),
  total: z.int().nonnegative().optional(),
  max: z.int().positive().optional(),
});
export type LoopPosition = z.infer<typeof loopPositionSchema>;
const json = z.json().transform((value): JsonValue => value);
const ref = z.int().positive();
const scope = {
  previous: z.string().optional(),
  steps: z.record(z.string(), json),
  refs: z.record(z.string(), ref).optional(),
};
const frame = z.discriminatedUnion("kind", [
  z.strictObject({
    ...scope,
    kind: z.literal("workflow"),
    input: json,
    inputRef: ref.optional(),
  }),
  z.strictObject({
    ...scope,
    kind: z.literal("loop"),
    position: loopPositionSchema,
    aggregate: json.optional(),
    aggregateRef: ref.optional(),
  }),
]);
export type WorkflowFrame = z.infer<typeof frame>;
export const workflowCommitSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("call"),
    input: json,
    nextPath: stepPathSchema,
  }),
  z.strictObject({
    kind: z.literal("iterate"),
    position: loopPositionSchema,
    item: json.optional(),
    aggregate: json.optional(),
    nextPath: stepPathSchema,
  }),
  z.strictObject({
    kind: z.literal("value"),
    value: json,
    control: z.enum(["[BREAK]", "[CONTINUE]"]).optional(),
    finished: loopPositionSchema.optional(),
    exhausted: z.literal(true).optional(),
    nextPath: stepPathSchema.nullable(),
  }),
]);
export type WorkflowCommit = z.infer<typeof workflowCommitSchema>;
export const workflowProgressSchema = z.strictObject({
  ...scope,
  stack: frame.array(),
  stepPath: stepPathSchema.optional(),
  lastStep: z.string().optional(),
  finishedLoop: loopPositionSchema.optional(),
  control: z.enum(["[BREAK]", "[CONTINUE]"]).optional(),
  label: z.string().optional(),
  exhausted: z.literal(true).optional(),
  preparedRef: ref.optional(),
  stepInputRef: ref.optional(),
  returned: json.optional(),
  returnedRef: ref.optional(),
  completedExecution: z.uuid().optional(),
  waitingFor: z.uuid().optional(),
  stepInput: json.optional(),
  input: json,
  next: z.string().nullable(),
  current: z.string().optional(),
});
export type WorkflowProgress = z.infer<typeof workflowProgressSchema>;
export function activeLoop(progress: WorkflowProgress) {
  for (let i = progress.stack.length - 1; i >= 0; i--) {
    const frame = progress.stack[i];
    if (frame?.kind === "loop") return frame.position;
  }
}
export function canContinue(run: RunRecord) {
  return (
    run.entryKind === "workflow" &&
    !run.resumeAbandonedAt &&
    run.workflow?.next !== null &&
    (run.phase === "paused" || !!run.workflow) &&
    run.phase !== "cancelling" &&
    (run.phase !== "finished" || run.result?.execution.status === "failed")
  );
}
export function resumeReason(run: RunRecord) {
  if (!canContinue(run)) return;
  if (run.phase === "finished") return "failure";
  if (run.phase === "paused") return "pause";
  if (run.phase === "running" && waitingQuestion(run)?.answer) return "answer";
  if (run.interruption && run.interruption.phase !== "cancelling")
    return "interruption";
}
export const pendingQuestionSchema = z.strictObject({
  questionId: z.uuid(),
  question: askInputSchema,
  status: z.enum(["pending", "deferred"]),
  draft: z.json().optional(),
  issues: z
    .array(
      z.strictObject({
        path: z.array(z.union([z.string(), z.number()])),
        message: z.string(),
      }),
    )
    .readonly(),
});
interface QuestionRecord {
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly status:
    | "pending"
    | "deferred"
    | "answered"
    | "skipped"
    | "cancelled";
}
export interface Question extends QuestionRecord {
  readonly stepPath?: StepPath;
  readonly round?: number;
  readonly executionId?: string;
  readonly validation?: "definition";
  readonly questionId: string;
  readonly kind: "question";
  readonly question: PendingQuestion["question"];
  readonly issues: PendingQuestion["issues"];
  readonly draft?: PendingQuestion["draft"];
  readonly step?: string;
  readonly origin?: "code" | "agent" | "workflow";
  readonly answer?: AcceptedAnswer;
}
export interface RuntimeOwner {
  readonly id: string;
  readonly pid: number;
}
export interface RunProcess {
  readonly pid: number;
  readonly kind: "execution" | "command";
}
export interface RunRecord {
  readonly timing?: {
    readonly waitingMs: number;
    readonly pausedMs: number;
    readonly pending: readonly string[];
  };
  readonly resumeAbandonedAt?: string;
  readonly reasoningEffort?: RunEffort;
  readonly executionSettings?: {
    readonly models: EffectiveModels;
    readonly environmentNames: readonly string[];
  };
  readonly pause?: PauseReason;
  readonly runId: string;
  readonly loom: LoomBinding;
  readonly displayName?: string;
  readonly workDirSource?: Exclude<WorkDirectoryChoice["source"], "required">;
  readonly input: JsonValue;
  readonly inputResources?: InputResources;
  readonly entryId?: string;
  readonly entryName?: string;
  readonly entryKind: DefinitionKind;
  readonly declaredOutputs?: CompiledEntry["output"];
  readonly workDir: string;
  readonly tempDir: string;
  readonly owner: RuntimeOwner;
  readonly phase: RunPhase;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly entryExecutionId?: string;
  readonly entryOutput?:
    | "pending"
    | { readonly result: ExecutionConclusion; readonly value?: JsonValue };
  readonly processes: readonly RunProcess[];
  readonly questions: readonly Question[];
  readonly files: readonly RunFile[];
  readonly workflow?: WorkflowProgress;
  readonly cleanupFailures: readonly CleanupFailure[];
  readonly interruption?: {
    readonly detectedAt: string;
    readonly phase: RunPhase;
    readonly reason: string;
  };
  readonly result?: RunResult;
  readonly resultRef?: number;
}
export function waitingQuestion(run: RunRecord) {
  const id = run.workflow?.waitingFor;
  return id ? run.questions.find((item) => item.questionId === id) : undefined;
}

export interface RunQuery extends PageOptions {
  readonly projectDir?: string;
  readonly order?: "asc" | "desc";
  readonly loomId?: string;
  readonly entryId?: string;
  readonly phase?: RunPhase;
  readonly status?: RunStatus["kind"];
  readonly text?: string;
}
export type RunHit = { readonly excerpt: string } & (
  | { readonly source: "run" | "file" | "result" }
  | { readonly source: "question"; readonly questionId: string }
  | {
      readonly source: "receipt";
      readonly questionId: string;
      readonly historyId?: number;
    }
);
export interface RunSummary
  extends Pick<
    RunRecord,
    | "runId"
    | "loom"
    | "displayName"
    | "entryId"
    | "entryName"
    | "entryKind"
    | "phase"
    | "pause"
    | "createdAt"
    | "updatedAt"
  > {
  readonly status: RunStatus;
  readonly conclusion?: ExecutionConclusion["status"];
  readonly hits?: readonly RunHit[];
}
export const runReadIssueSchema = z.strictObject({
  runId: runIdSchema,
  reason: z.literal("unsupported-record"),
});
export interface RunPage extends Page<RunSummary> {
  readonly issues?: readonly z.infer<typeof runReadIssueSchema>[];
}
export const runQuerySchema = pageOptionsSchema.extend({
  projectDir: absolutePathSchema.optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
  loomId: loomIdSchema.optional(),
  entryId: entryIdSchema.optional(),
  phase: runPhaseSchema.optional(),
  status: z.enum(["open", "ended"]).optional(),
  text: z.string().trim().toLowerCase().optional(),
});
export type RunEventInput =
  | { readonly type: "created"; readonly data: RunRecord }
  | {
      readonly type: "resume-abandoned";
      readonly data: { readonly step: string };
    }
  | {
      readonly type: "phase";
      readonly data: { readonly phase: RunPhase; readonly pause?: PauseReason };
    }
  | {
      readonly type: "execution";
      readonly data: {
        readonly executionId: string;
        readonly action: "created" | "completed";
      };
    }
  | { readonly type: "question"; readonly data: Question }
  | {
      readonly type: "model-warning";
      readonly data: {
        readonly executionId: string;
        readonly model: string;
        readonly capability: "json" | "tools" | "toolsWithJson";
      };
    }
  | { readonly type: "storage"; readonly data: RunFile }
  | {
      readonly type: "step";
      readonly data: { readonly name: string } & (
        | { readonly action: "started" }
        | { readonly action: "committed"; readonly next: string | null }
        | { readonly action: "stopped"; readonly result: ExecutionConclusion }
      );
    }
  | {
      readonly type: "shared-work-dir";
      readonly data: {
        readonly path: string;
        readonly looms: readonly string[];
      };
    }
  | {
      readonly type: "answer";
      readonly data: {
        readonly questionId: string;
        readonly answer: AskSubmission;
        readonly accepted?: AcceptedAnswer;
        readonly result: SubmissionResult;
      };
    }
  | {
      readonly type: "process";
      readonly data: { readonly process: RunProcess; readonly active: boolean };
    }
  | {
      readonly type: "interrupted";
      readonly data: NonNullable<RunRecord["interruption"]>;
    }
  | { readonly type: "finished"; readonly data: RunResult };

export interface HistoryLinks<Attempt = number> {
  readonly stepPath?: StepPath;
  readonly loop?: LoopPosition;
  readonly executionId?: string;
  readonly attempt?: Attempt;
  readonly cancellationReason?: string;
  readonly continuation?: {
    readonly reason: "failure" | "interruption" | "pause";
    readonly from?: { readonly name: string; readonly attempt?: number };
    readonly target: string;
  };
}

export const boundaryFactSchema = z.strictObject({
  boundary: z.enum([
    "entry.input.schema",
    "agent.input.transform",
    "entry.input.transform",
    "entry.output.transform",
    "agent.input.schema",
    "agent.output.decode",
    "component.output.schema",
    "agent.result.schema",
    "step.input.transform",
    "step.input.schema",
    "step.output.transform",
    "step.output.validate",
    "step.route",
    "step.map",
    "workflow.input.schema",
    "workflow.output.schema",
    "loop.map",
    "loop.reduce",
    "loop.until",
    "input.json",
    "output.json",
    "raw-output.json",
    "code.fn",
    "agent.generate",
    "tool.input.schema",
  ]),
  outcome: z.discriminatedUnion("status", [
    z.strictObject({ status: z.enum(["started", "succeeded"]) }),
    z.strictObject({ status: z.literal("failed"), error: loomErrorDataSchema }),
  ]),
});
export type BoundaryFact = z.infer<typeof boundaryFactSchema>;
export type BoundaryEntry = {
  readonly type: "boundary";
  readonly data: BoundaryFact & { readonly executionId?: string };
};
export type AgentReceiptEntry = {
  readonly type: "agent-receipt";
  readonly data: { readonly executionId: string; readonly facts: AgentFacts };
};
export type ToolCallEntry = {
  readonly type: "tool-call";
  readonly data: {
    readonly executionId: string;
    readonly call: import("../executions/contracts.ts").AgentToolCall;
  };
};
export type RunFact =
  | RunEventInput
  | BoundaryEntry
  | AgentReceiptEntry
  | ToolCallEntry;
export type StoredHistoryEntry = RunFact & {
  readonly runId: string;
  readonly at: string;
  readonly history?: HistoryLinks<number | "self">;
};

export class RunInterruptedError extends Error {
  override readonly name = "RunInterruptedError";
  constructor(readonly run: RunRecord) {
    super(
      `Run ${run.runId} was interrupted; Kernel cannot verify that its previous worker and managed command groups have stopped`,
    );
  }
}
