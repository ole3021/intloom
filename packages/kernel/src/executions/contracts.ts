import {
  agentPurposeSchema,
  loomIdSchema,
  packageIdentitySchema,
  compiledToolSchema,
  toolNameSchema,
  type RuntimeInfo,
  type JsonValue,
  type KernelInfo,
  type StepPath,
  type LoomInfo,
  type PackageIdentity,
} from "@intloom/loom-sdk/framework";
import { effortPlanEntrySchema } from "../protocol/effort.ts";
import { effortSchema, modelRefSchema } from "../providers/contracts.ts";
import { z } from "zod";
import { loomErrorDataSchema } from "../errors.ts";
import {
  pageOptionsSchema,
  type PageOptions,
} from "../persistence/pagination.ts";

export const executionIdSchema = z.uuid();

export const executionConclusionSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("succeeded") }),
  z.strictObject({
    status: z.enum(["failed", "cancelled"]),
    error: loomErrorDataSchema,
  }),
]);
export type ExecutionConclusion = z.infer<typeof executionConclusionSchema>;

export const runtimeInfoSchema = z.strictObject({
  locale: z.string(),
  timeZone: z.string(),
  platform: z.string(),
  arch: z.string(),
  nodeVersion: z.string(),
});

export const executionContextInfoSchema = z.strictObject({
  kernel: z.strictObject({ version: z.string() }),
  loom: packageIdentitySchema.extend({ loomProtocol: z.string() }),
  runtime: runtimeInfoSchema,
});
export interface ExecutionContextInfo {
  readonly kernel: KernelInfo;
  readonly loom: LoomInfo;
  readonly runtime: RuntimeInfo;
}

export const executionMetadataSchema = z.strictObject({
  context: executionContextInfoSchema,
  runtime: runtimeInfoSchema,
});
export interface ExecutionMetadata {
  readonly context: ExecutionContextInfo;
  readonly runtime: RuntimeInfo;
}

export const agentRequestSchema = z.strictObject({
  correction: z.literal(true).optional(),
  prompt: z.string(),
  instructions: z.string(),
  tools: z
    .array(compiledToolSchema.extend({ description: z.string().trim().min(1) }))
    .optional(),
});
export type AgentRequest = z.infer<typeof agentRequestSchema> & {
  readonly model?: string;
};

export const agentToolInvocationSchema = z.strictObject({
  executionId: executionIdSchema,
  name: toolNameSchema,
  input: z.json(),
});

export const agentToolResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("rejected") }),
  z.strictObject({
    status: z.literal("succeeded"),
    value: z
      .json()
      .transform((value): JsonValue => value)
      .optional(),
  }),
]);
export type AgentToolResult = z.infer<typeof agentToolResultSchema>;
export type AgentToolInvoker = (
  name: string,
  input: JsonValue,
) => Promise<AgentToolResult>;

export type AgentToolCall = {
  readonly callId: string;
  readonly name: string;
  readonly startedAt: string;
} & (
  | { readonly status: "running" }
  | {
      readonly status:
        | "succeeded"
        | "rejected"
        | "failed"
        | "cancelled"
        | "interrupted";
      readonly endedAt: string;
    }
);

const count = z.number().int().nonnegative().optional();
export const metricsSchema = z.strictObject({
  generations: z.int().nonnegative(),
  corrections: z.int().nonnegative(),
  requests: z.int().nonnegative(),
  modelMs: z.int().nonnegative(),
  incomplete: z.boolean(),
});
export const agentFactsSchema = z.strictObject({
  metrics: metricsSchema.optional(),
  effort: effortPlanEntrySchema
    .extend({
      requested: effortSchema.optional(),
      reported: effortSchema.optional(),
    })
    .optional(),
  modelRef: modelRefSchema.optional(),
  modelPurpose: agentPurposeSchema.optional(),
  model: z.string(),
  usage: z
    .strictObject({
      inputTokens: count,
      outputTokens: count,
      reasoningTokens: count,
      totalTokens: count,
    })
    .optional(),
});
export type AgentFacts = z.infer<typeof agentFactsSchema>;
export type AgentObservation = Pick<AgentFacts, "model" | "usage"> & {
  modelMs?: number;
  reportedEffort?: string;
};
export type AgentAdapter = (
  request: AgentRequest,
  signal: AbortSignal,
  invokeTool?: AgentToolInvoker,
  recordReceipt?: (facts: AgentObservation) => void,
  requestStarted?: () => void,
) => Promise<{ text: string; facts: AgentObservation }>;

export type ExecutionAssociation = { mode: "run"; runId: string };

export interface ExecutionResult {
  readonly result: ExecutionConclusion;
  readonly value?: JsonValue;
  readonly agent?: AgentFacts;
}

export const executionResultSchema = z.strictObject({
  result: executionConclusionSchema,
  value: z.json().optional(),
  agent: agentFactsSchema.optional(),
});

export interface InvocationResult extends ExecutionResult {
  readonly metadata: ExecutionMetadata;
}
export const invocationResultSchema = executionResultSchema.extend({
  metadata: executionMetadataSchema,
});

export interface ExecutionCompletion extends ExecutionResult {
  readonly completedAt: string;
}

export type ExecutionRecord = ExecutionAssociation & {
  readonly stepPath?: StepPath;
  readonly package: PackageIdentity;
  readonly kind: "code" | "agent";
  readonly input?: JsonValue;
  readonly parentId?: string;
  readonly executionId: string;
  readonly createdAt: string;
  readonly metadata?: ExecutionMetadata;
  readonly toolCalls?: readonly AgentToolCall[];
  readonly completion?: ExecutionCompletion;
};

export type RunExecution = ExecutionRecord;

export interface ExecutionQuery extends PageOptions {
  readonly loomId?: string;
  readonly runId?: string;
  readonly mode?: ExecutionAssociation["mode"];
  readonly status?: "recorded" | ExecutionConclusion["status"];
}

export const executionQuerySchema = pageOptionsSchema.extend({
  loomId: loomIdSchema.optional(),
  runId: executionIdSchema.optional(),
  mode: z.literal("run").optional(),
  status: z.enum(["recorded", "succeeded", "failed", "cancelled"]).optional(),
});
