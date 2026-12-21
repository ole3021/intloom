import {
  acceptedAnswerSchema,
  definitionKindSchema,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { agentFactsSchema, exeResultSchema } from "../executions/contracts.ts";
import {
  localLoomBindingSchema,
  npmLoomBindingSchema,
} from "../installations/contracts.ts";
import {
  pauseReasonSchema,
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
  exeId: id,
  createdAt: text,
  updatedAt: text,
  status: questionStatus,
};
export const question = pendingQuestionSchema.extend({
  ...questionRecord,
  exeId: id.optional(),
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
  entryKind: definitionKindSchema,
  loom: z.union([
    localLoomBindingSchema,
    npmLoomBindingSchema,
    localLoomBindingSchema.extend({ source: z.literal("installed") }),
  ]),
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
export const exeFields = { exeId: id, kind: executable, createdAt: text };
const exeState = z.strictObject({
  ...exeFields,
  completedAt: text.optional(),
  result: exeResultSchema.optional(),
  usage: agentFactsSchema.shape.usage,
});
const tokens = z.strictObject({ known: count, reportedBy: count }).optional();
const stateFields = z.strictObject({
  phase: runPhaseSchema,
  pause: pauseReasonSchema.optional(),
  updatedAt: text,
  status: runStatusSchema,
  workflow: z
    .strictObject({
      previous: text.optional(),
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
  conclusion: exeResultSchema.optional(),
  outputStatus: z.enum(["none", "ready", "incomplete"]).optional(),
  agentExes: count,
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
  state: stateFields.extend({ ...runIdentity, exes: exeState.array() }),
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
        "conclusion",
        "outputStatus",
        "interruption",
        "pause",
      ]),
    ),
    exe: exeState.optional(),
    question: question.optional(),
    file: runFileSchema.optional(),
  }),
});
