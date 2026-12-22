import {
  absolutePathSchema,
  askSubmissionSchema,
  definitionKindSchema,
  loomManifestSchema,
} from "@intloom/loom-sdk/framework";
import { recordedPackageSchema } from "../installations/contracts.ts";
import { z } from "zod";
import { errorType } from "../errors.ts";
import {
  agentFactsSchema,
  completeExeSchema,
  exeMetadataSchema,
  exeResultSchema,
} from "../executions/contracts.ts";
import {
  authorizationAnswerSchema,
  boundaryFactSchema,
  pauseReasonSchema,
  runPhaseSchema,
  startRunSchema,
} from "../runs/contracts.ts";
import { runResultSchema } from "../runs/result.ts";
import { runFileSchema } from "./outcome.ts";
import {
  questionStatus,
  questionRecord,
  question,
  submission,
  interruption,
  runIdentity,
  conclusion,
  exeFields,
} from "./state.ts";

const id = z.uuid();
const text = z.string().min(1);
const position = z.int().positive();

const toolStatus = z.enum([
  "succeeded",
  "rejected",
  "failed",
  "cancelled",
  "interrupted",
]);
const toolCall = z.strictObject({ callId: text, name: text, startedAt: text });
export const execution = z.strictObject({
  ...exeFields,
  mode: z.literal("run"),
  runId: id,
  package: recordedPackageSchema,
  input: z.json().optional(),
  parentId: id.optional(),
  metadata: exeMetadataSchema.optional(),
  toolCalls: z
    .array(
      z.discriminatedUnion("status", [
        toolCall.extend({ status: z.literal("running") }),
        toolCall.extend({ status: toolStatus, endedAt: text }),
      ]),
    )
    .optional(),
  completion: completeExeSchema.extend({ completedAt: text }).optional(),
});
const link = {
  historyId: position,
  runId: id,
  at: text,
  attempt: position.optional(),
  exeId: id.optional(),
  continuation: z
    .strictObject({
      reason: z.enum(["failure", "interruption", "pause"]),
      target: text,
      from: z
        .strictObject({ name: text, attempt: position.optional() })
        .optional(),
    })
    .optional(),
};
const phase = { phase: runPhaseSchema, pause: pauseReasonSchema.optional() };
const exe = { exeId: id, action: z.enum(["created", "completed"]) };
const processFact = {
  process: z.strictObject({
    pid: position,
    kind: z.enum(["execution", "command"]),
  }),
  active: z.boolean(),
};
const warning = {
  exeId: id,
  model: z.string(),
  capability: z.enum(["json", "tools", "toolsWithJson"]),
};
const outcome = { status: conclusion, errorType: errorType.optional() };
export const history = z.discriminatedUnion("type", [
  z.strictObject({ ...link, type: z.literal("unavailable") }),
  z.strictObject({ ...link, type: z.literal("resume-abandoned"), step: text }),
  z.strictObject({
    ...link,
    type: z.literal("created"),
    entryId: runIdentity.entryId,
    entryName: runIdentity.entryName,
    entryKind: definitionKindSchema,
  }),
  z.strictObject({ ...link, type: z.enum(["phase", "interrupted"]), ...phase }),
  z.strictObject({ ...link, type: z.literal("exe"), ...exe }),
  z.strictObject({
    ...link,
    type: z.literal("agent-receipt"),
    exeId: id,
    ...agentFactsSchema.shape,
  }),
  z.strictObject({
    ...link,
    type: z.literal("tool-call"),
    exeId: id,
    callId: text,
    name: text,
    status: toolStatus.or(z.literal("running")),
  }),
  z.strictObject({
    ...link,
    type: z.literal("question"),
    exeId: id.optional(),
    questionId: id,
    status: questionStatus,
  }),
  z.strictObject({
    ...link,
    type: z.literal("answer"),
    questionId: id,
    submission: z.enum(["answered", "skipped", "deferred"]),
    status: z.enum(["pending", "accepted"]),
  }),
  z.strictObject({
    ...link,
    type: z.literal("authorization"),
    id,
    exeId: id,
    status: questionStatus,
  }),
  z.strictObject({
    ...link,
    type: z.literal("authorization-answer"),
    id,
    submission: authorizationAnswerSchema,
    status: z.literal("accepted"),
  }),
  z.strictObject({ ...link, type: z.literal("model-warning"), ...warning }),
  z.strictObject({
    ...link,
    type: z.literal("storage"),
    ...runFileSchema.omit({ description: true }).shape,
  }),
  z.strictObject({
    ...link,
    type: z.literal("shared-work-dir"),
    path: absolutePathSchema,
  }),
  z
    .strictObject({
      ...link,
      type: z.literal("step"),
      name: text,
      action: z.enum(["started", "committed", "stopped"]),
      next: text.nullable().optional(),
      status: conclusion.optional(),
      errorType: errorType.optional(),
    })
    .refine(
      (step) =>
        (step.action === "committed") === (step.next !== undefined) &&
        (step.action === "stopped") === (step.status !== undefined),
    ),
  z.strictObject({ ...link, type: z.literal("process"), ...processFact }),
  z.strictObject({ ...link, type: z.literal("finished"), ...outcome }),
  z.strictObject({
    ...link,
    type: z.literal("boundary"),
    boundary: boundaryFactSchema.shape.boundary,
    status: z.enum(["started", "succeeded", "failed"]),
    errorType: errorType.optional(),
  }),
]);

function detail<T extends string, S extends z.ZodType>(type: T, data: S) {
  return z.strictObject({
    ...link,
    type: z.literal(type),
    data,
    cancellationReason: z.string().optional(),
  });
}
export const historyDetail = z.discriminatedUnion("type", [
  detail(
    "created",
    z.strictObject({
      ...runIdentity,
      input: z.json(),
      inputResources: startRunSchema.shape.inputResources,
      declaredOutputs: loomManifestSchema.shape.output
        .removeDefault()
        .optional(),
      workDir: absolutePathSchema,
      workDirSource: z.enum(["project", "request", "loom", "run"]).optional(),
    }),
  ),
  detail("phase", z.strictObject(phase)),
  detail("resume-abandoned", z.strictObject({ step: text })),
  detail("exe", z.strictObject(exe)),
  detail(
    "agent-receipt",
    z.strictObject({ exeId: id, facts: agentFactsSchema }),
  ),
  detail(
    "tool-call",
    z.strictObject({
      exeId: id,
      call: execution.shape.toolCalls.unwrap().element,
    }),
  ),
  detail("question", question),
  detail(
    "answer",
    z.strictObject({
      questionId: id,
      answer: askSubmissionSchema,
      accepted: question.shape.answer,
      result: submission,
    }),
  ),
  detail(
    "authorization",
    z.strictObject({
      ...questionRecord,
      id,
      kind: z.literal("authorization"),
      request: z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("command") }),
        z.strictObject({
          kind: z.literal("path"),
          operation: z.enum(["read", "write", "remove"]),
        }),
      ]),
    }),
  ),
  detail(
    "authorization-answer",
    z.strictObject({
      id,
      answer: authorizationAnswerSchema,
      result: z.strictObject({ status: z.literal("accepted") }),
    }),
  ),
  detail("model-warning", z.strictObject(warning)),
  detail("storage", runFileSchema),
  detail(
    "shared-work-dir",
    z.strictObject({ path: absolutePathSchema, looms: z.array(text) }),
  ),
  detail(
    "step",
    z.discriminatedUnion("action", [
      z.strictObject({ name: text, action: z.literal("started") }),
      z.strictObject({
        name: text,
        action: z.literal("stopped"),
        result: exeResultSchema,
      }),
      z.strictObject({
        name: text,
        action: z.literal("committed"),
        next: text.nullable(),
      }),
    ]),
  ),
  detail("process", z.strictObject(processFact)),
  detail("interrupted", interruption),
  detail("finished", runResultSchema),
  detail("boundary", boundaryFactSchema.extend({ exeId: id.optional() })),
]);
