import {
  acceptedAnswerSchema,
  definitionKindSchema,
  entryIdSchema,
  stepPathSchema,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import {
  agentFactsSchema,
  executionConclusionSchema,
  metricsSchema,
} from "../executions/contracts.ts";
import { recordedLoomSchema } from "../installations/contracts.ts";
import {
  pauseReasonSchema,
  loopPositionSchema,
  pendingQuestionSchema,
  runPhaseSchema,
} from "../runs/contracts.ts";
import { runFileSchema } from "./outcome.ts";
import { runStatusSchema } from "./status.ts";

const id = z.uuid();
const text = z.string().min(1);
const count = z.int().nonnegative();
const position = z.int().positive();
export const questionStatus = z.enum([
  "pending",
  "deferred",
  "answered",
  "skipped",
  "cancelled",
]);
export const questionRecord = {
  executionId: id,
  createdAt: text,
  updatedAt: text,
  status: questionStatus,
};
export const question = pendingQuestionSchema.extend({
  stepPath: stepPathSchema.optional(),
  round: count.optional(),
  ...questionRecord,
  executionId: id.optional(),
  validation: z.literal("definition").optional(),
  kind: z.literal("question"),
  step: text.optional(),
  origin: z.enum(["code", "agent", "workflow"]).optional(),
  answer: acceptedAnswerSchema.optional(),
});
export const submission = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("accepted"),
    resumeRequired: z.literal(true).optional(),
  }),
  z.strictObject({
    status: z.literal("pending"),
    question: pendingQuestionSchema,
  }),
]);
export const interruption = z.strictObject({
  detectedAt: text,
  phase: runPhaseSchema,
  reason: z.string(),
});
export const runIdentity = {
  runId: id,
  createdAt: text,
  displayName: z.string().optional(),
  entryId: entryIdSchema.optional(),
  entryName: text.optional(),
  entryKind: definitionKindSchema,
  loom: recordedLoomSchema,
};
const hit = z.discriminatedUnion("source", [
  z.strictObject({
    source: z.enum(["run", "file", "result"]),
    excerpt: z.string(),
  }),
  z.strictObject({
    source: z.literal("question"),
    questionId: id,
    excerpt: z.string(),
  }),
  z.strictObject({
    source: z.literal("receipt"),
    questionId: id,
    historyId: position.optional(),
    excerpt: z.string(),
  }),
]);
export const conclusion = z.enum(["succeeded", "failed", "cancelled"]);
export const summary = z.strictObject({
  ...runIdentity,
  updatedAt: text,
  phase: runPhaseSchema,
  pause: pauseReasonSchema.optional(),
  status: runStatusSchema,
  conclusion: conclusion.optional(),
  hits: hit.array().optional(),
});

const executable = z.enum(["code", "agent"]);
export const executionFields = {
  executionId: id,
  kind: executable,
  createdAt: text,
  stepPath: stepPathSchema.optional(),
};
const executionState = z.strictObject({
  ...executionFields,
  completedAt: text.optional(),
  result: executionConclusionSchema.optional(),
  usage: agentFactsSchema.shape.usage,
  metrics: metricsSchema.optional(),
  toolCalls: count.optional(),
});
const tokens = z.strictObject({ known: count, reportedBy: count }).optional();
const stateFields = z.strictObject({
  resumeReason: z
    .enum(["failure", "pause", "answer", "interruption"])
    .optional(),
  resumeAbandonedAt: z.iso.datetime().optional(),
  phase: runPhaseSchema,
  pause: pauseReasonSchema.optional(),
  updatedAt: text,
  status: runStatusSchema,
  workflow: z
    .strictObject({
      previous: text.optional(),
      stepPath: stepPathSchema.optional(),
      label: text.optional(),
      loop: loopPositionSchema.optional(),
      current: text.optional(),
      waitingFor: id.optional(),
      next: text.nullable(),
    })
    .optional(),
  questions: question
    .extend({ status: pendingQuestionSchema.shape.status })
    .array(),
  recordedQuestions: question.array().optional(),
  interruption: interruption.optional(),
  cleanupFailures: z.array(
    z.strictObject({ path: z.string(), message: z.string() }),
  ),
  files: runFileSchema.array(),
  resultReady: z.boolean(),
  elapsedMs: z.number().optional(),
  timing: z
    .strictObject({ executionMs: count, waitingMs: count, pausedMs: count })
    .optional(),
  conclusion: executionConclusionSchema.optional(),
  outputStatus: z.enum(["none", "ready", "incomplete"]).optional(),
  agentExecutionCount: count,
  metrics: metricsSchema.extend({ toolCalls: count }).optional(),
  usage: z.strictObject({
    inputTokens: tokens,
    outputTokens: tokens,
    reasoningTokens: tokens,
    totalTokens: tokens,
  }),
});
export const snapshot = z.strictObject({
  revision: count,
  cursor: text,
  state: stateFields.extend({
    ...runIdentity,
    executions: executionState.array(),
  }),
});
export const update = z.strictObject({
  runId: id,
  revision: position,
  previousCursor: text,
  cursor: text,
  change: z.strictObject({
    set: stateFields.partial(),
    removed: z.array(
      z.enum([
        "workflow",
        "elapsedMs",
        "timing",
        "resumeReason",
        "conclusion",
        "outputStatus",
        "interruption",
        "pause",
      ]),
    ),
    execution: executionState.optional(),
    question: question.optional(),
    file: runFileSchema.optional(),
  }),
});
