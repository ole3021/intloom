import {
  loomIdSchema,
  packageIdentitySchema,
  compiledToolSchema,
  toolNameSchema,
  type ExecutionRuntimeInfo,
  type JsonValue,
  type KernelInfo,
  type LoomInfo,
  type PackageIdentity,
} from "@intloom/loom-sdk";
import { z } from "zod";
import { loomErrorDataSchema } from "../errors.ts";
import {
  pageOptionsSchema,
  type PageOptions,
} from "../persistence/pagination.ts";

export const executionIdSchema = z.uuid();

export const executionResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("succeeded") }),
  z.strictObject({
    status: z.enum(["failed", "cancelled"]),
    error: loomErrorDataSchema,
  }),
]);
export type ExecutionResult = z.infer<typeof executionResultSchema>;

export const runtimeInfoSchema = z.strictObject({
  locale: z.string(),
  timeZone: z.string(),
  platform: z.string(),
  arch: z.string(),
  nodeVersion: z.string(),
});

export const executionContextInfoSchema = z.strictObject({
  kernel: z.strictObject({ version: z.string() }),
  loom: packageIdentitySchema.extend({ schemaVersion: z.string() }),
  runtime: runtimeInfoSchema,
});
export interface ExecutionContextInfo {
  readonly kernel: KernelInfo;
  readonly loom: LoomInfo;
  readonly runtime: ExecutionRuntimeInfo;
}

export const executionMetadataSchema = z.strictObject({
  context: executionContextInfoSchema,
  runtime: runtimeInfoSchema,
});
export interface ExecutionMetadata {
  readonly context: ExecutionContextInfo;
  readonly runtime: ExecutionRuntimeInfo;
}

export const agentRequestSchema = z.strictObject({
  prompt: z.string(),
  instructions: z.string(),
  model: z.string().optional(),
  tools: z
    .array(compiledToolSchema.extend({ description: z.string().trim().min(1) }))
    .optional(),
});
export type AgentRequest = z.infer<typeof agentRequestSchema>;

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
export const agentFactsSchema = z.strictObject({
  model: z.string(),
  usage: z
    .strictObject({
      inputTokens: count,
      outputTokens: count,
      totalTokens: count,
    })
    .optional(),
});
export type AgentFacts = z.infer<typeof agentFactsSchema>;
export type AgentAdapter = (
  request: AgentRequest,
  signal: AbortSignal,
  invokeTool?: AgentToolInvoker,
  recordReceipt?: (facts: AgentFacts) => void,
) => Promise<{ text: string; facts: AgentFacts }>;

const executionFields = {
  package: packageIdentitySchema,
  kind: z.enum(["code", "agent"]),
  input: z.unknown().optional(),
  parentId: executionIdSchema.optional(),
  metadata: executionMetadataSchema.optional(),
};
export const executionAssociationSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("chat") }),
  z.strictObject({ mode: z.literal("run"), runId: executionIdSchema }),
  z.strictObject({
    mode: z.literal("patch"),
    runId: executionIdSchema,
    patchId: z.string().regex(/^PCH-\d{4,}$/),
  }),
]);
export type ExecutionAssociation = z.infer<typeof executionAssociationSchema>;
export type CreateExecution = {
  readonly package: PackageIdentity;
  readonly kind: "code" | "agent";
  readonly input?: JsonValue;
  readonly metadata?: ExecutionMetadata;
} & (
  | (ExecutionAssociation & { readonly parentId?: never })
  | { readonly parentId: string; readonly mode?: never }
);
export const createExecutionSchema = z.union([
  ...executionAssociationSchema.options.map((schema) =>
    schema.extend({ ...executionFields, parentId: z.never().optional() }),
  ),
  z.strictObject({
    ...executionFields,
    parentId: executionIdSchema,
  }),
]);

export interface CompleteExecution {
  readonly result: ExecutionResult;
  readonly value?: JsonValue;
  readonly agent?: AgentFacts;
}

export const completeExecutionSchema = z.strictObject({
  result: executionResultSchema,
  value: z.json().optional(),
  agent: agentFactsSchema.optional(),
});

export interface ExecResult extends CompleteExecution {
  readonly metadata: ExecutionMetadata;
}
export const execResultSchema = completeExecutionSchema.extend({
  metadata: executionMetadataSchema,
});

export interface ExecutionCompletion extends CompleteExecution {
  readonly completedAt: string;
}

export type ExecutionRecord = ExecutionAssociation & {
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

export interface ExecutionQuery extends PageOptions {
  readonly loomId?: string;
  readonly runId?: string;
  readonly mode?: ExecutionAssociation["mode"];
  readonly status?: "recorded" | ExecutionResult["status"];
}

export const executionQuerySchema = pageOptionsSchema.extend({
  loomId: loomIdSchema.optional(),
  runId: executionIdSchema.optional(),
  mode: z.enum(["chat", "run", "patch"]).optional(),
  status: z.enum(["recorded", "succeeded", "failed", "cancelled"]).optional(),
});

export type ExecutionEvent = {
  readonly sequence: number;
  readonly executionId: string;
  readonly at: string;
} & (
  | { readonly type: "recorded"; readonly data: ExecutionRecord }
  | { readonly type: "completed"; readonly data: ExecutionCompletion }
  | { readonly type: "tool-call"; readonly data: AgentToolCall }
);
