import {
  absolutePathSchema,
  askInputSchema,
  loomIdSchema,
  packageIdentitySchema,
  workflowStepResultSchema,
  type AskSubmission,
  type DefinitionKind,
  type JsonValue,
} from "@intloom/loom-sdk";
import { z } from "zod";
import {
  pageOptionsSchema,
  type PageOptions,
} from "../persistence/pagination.ts";
import type { CleanupFailure } from "../tools/fs.ts";
import type { Interaction, SubmissionResult } from "../tools/interactions.ts";
import {
  localLoomBindingSchema,
  npmLoomBindingSchema,
  type LoomBinding,
} from "../installations/contracts.ts";
import type { RunFile, RunResult } from "./result.ts";
import type { AgentFacts, ExecutionResult } from "../executions/contracts.ts";
import { loomErrorDataSchema } from "../errors.ts";

export const runIdSchema = z.uuid();
export const runPhaseSchema = z.enum([
  "preparing",
  "running",
  "cancelling",
  "finalizing",
  "finished",
]);
export type RunPhase = z.infer<typeof runPhaseSchema>;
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
  loom: z.union([
    localLoomBindingSchema,
    npmLoomBindingSchema,
    packageIdentitySchema,
  ]),
  input: z.unknown(),
  inputResources: inputResourcesSchema.optional(),
  workDir: z.string().min(1).optional(),
  env: environmentSchema.optional(),
});
export type StartRunInput = Omit<z.infer<typeof startRunSchema>, "input"> & {
  readonly input: JsonValue;
};

export const workflowProgressSchema = z.strictObject({
  input: z.json().transform((value): JsonValue => value),
  next: z.string().nullable(),
  previous: z.string().optional(),
  current: z.string().optional(),
  steps: z.record(z.string(), workflowStepResultSchema),
});
export type WorkflowProgress = z.infer<typeof workflowProgressSchema>;
export const authorizationRequestSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("path"),
    path: z.string(),
    operation: z.enum(["read", "write", "remove"]),
  }),
  z.strictObject({
    kind: z.literal("command"),
    command: z.string(),
    args: z.array(z.string()).readonly(),
    cwd: z.string(),
    env: environmentSchema.optional(),
  }),
]);
export type AuthorizationRequest = z.infer<typeof authorizationRequestSchema>;
export const authorizationAnswerSchema = z.enum(["once", "run", "deny"]);
export type AuthorizationAnswer = z.infer<typeof authorizationAnswerSchema>;
export const interactionSchema = z.strictObject({
  id: z.uuid(),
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
export type RunInteraction = {
  readonly id: string;
  readonly executionId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly status:
    | "pending"
    | "deferred"
    | "answered"
    | "skipped"
    | "cancelled";
} & (
  | {
      readonly kind: "question";
      readonly question: Interaction["question"];
      readonly issues: Interaction["issues"];
      readonly draft?: Interaction["draft"];
    }
  | { readonly kind: "authorization"; readonly request: AuthorizationRequest }
);
export interface RuntimeOwner {
  readonly id: string;
  readonly pid: number;
}
export interface RunProcess {
  readonly pid: number;
  readonly kind: "execution" | "command";
}
export interface RunRecord {
  readonly runId: string;
  readonly loom: LoomBinding;
  readonly input: JsonValue;
  readonly inputResources?: InputResources;
  readonly entryKind: DefinitionKind;
  readonly workDir: string;
  readonly tempDir: string;
  readonly owner: RuntimeOwner;
  readonly phase: RunPhase;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly entryExecutionId?: string;
  readonly processes: readonly RunProcess[];
  readonly interactions: readonly RunInteraction[];
  readonly files: readonly RunFile[];
  readonly workflow?: WorkflowProgress;
  readonly cleanupFailures: readonly CleanupFailure[];
  readonly interruption?: {
    readonly detectedAt: string;
    readonly phase: RunPhase;
    readonly reason: string;
  };
  readonly result?: RunResult;
}
export interface RunQuery extends PageOptions {
  readonly loomId?: string;
  readonly phase?: RunPhase;
}
export interface RunSummary
  extends Pick<
    RunRecord,
    "runId" | "loom" | "entryKind" | "phase" | "createdAt" | "updatedAt"
  > {
  readonly conclusion?: ExecutionResult["status"];
}
export const runQuerySchema = pageOptionsSchema.extend({
  loomId: loomIdSchema.optional(),
  phase: runPhaseSchema.optional(),
});
export type RunEvent = {
  readonly runId: string;
  readonly sequence: number;
  readonly cursor: string;
  readonly at: string;
} & (
  | { readonly type: "created"; readonly data: RunRecord }
  | { readonly type: "phase"; readonly data: { readonly phase: RunPhase } }
  | {
      readonly type: "execution";
      readonly data: {
        readonly executionId: string;
        readonly action: "created" | "completed";
      };
    }
  | { readonly type: "interaction"; readonly data: RunInteraction }
  | { readonly type: "storage"; readonly data: RunFile }
  | {
      readonly type: "step";
      readonly data: { readonly name: string } & (
        | { readonly action: "started" }
        | { readonly action: "committed"; readonly next: string | null }
        | { readonly action: "stopped"; readonly result: ExecutionResult }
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
        readonly id: string;
        readonly answer: AskSubmission | AuthorizationAnswer;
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
  | { readonly type: "finished"; readonly data: RunResult }
);
export type RunEventInput = RunEvent extends infer E
  ? E extends RunEvent
    ? Omit<E, "runId" | "sequence" | "cursor" | "at">
    : never
  : never;

export interface JournalDetail<Attempt = number> {
  readonly executionId?: string;
  readonly attempt?: Attempt;
  readonly cancellationReason?: string;
  readonly continuation?: {
    readonly reason: "failure" | "interruption";
    readonly from?: { readonly name: string; readonly attempt?: number };
    readonly target: string;
  };
  readonly internalOnly?: true;
}

export const boundaryFactSchema = z.strictObject({
  boundary: z.enum([
    "entry.input.schema",
    "agent.input.transform",
    "agent.input.schema",
    "agent.output.decode",
    "component.output.schema",
    "agent.result.schema",
    "step.input.transform",
    "step.input.schema",
    "step.output.transform",
    "step.output.validate",
    "step.route",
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
export type JournalEntry<Attempt = number> = (
  | RunEvent
  | (Pick<RunEvent, "runId" | "sequence" | "cursor" | "at"> &
      (BoundaryEntry | AgentReceiptEntry | ToolCallEntry))
) & { readonly journal?: JournalDetail<Attempt> };

export class RunInterruptedError extends Error {
  override readonly name = "RunInterruptedError";
  constructor(readonly run: RunRecord) {
    super(
      `Run ${run.runId} was interrupted; confirm its processes stopped before finalizing`,
    );
  }
}
