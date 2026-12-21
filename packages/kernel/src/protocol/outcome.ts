import {
  absolutePathSchema,
  entryIdSchema,
  definitionKindSchema,
  type JsonValue,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { loomErrorDataSchema } from "../errors.ts";
import { endedRunStatusSchema } from "./status.ts";

const outputIssue = z.strictObject({
  name: z.string().min(1),
  path: absolutePathSchema,
  reason: z.string().min(1),
});
export type OutputIssue = z.infer<typeof outputIssue>;

const outputCheck = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.enum(["none", "ready"]),
    issues: z.tuple([]).readonly(),
  }),
  z.strictObject({
    status: z.literal("incomplete"),
    issues: z.tuple([outputIssue]).rest(outputIssue).readonly(),
  }),
]);

const artifactFields = {
  description: z.string().optional(),
  source: z.strictObject({
    runId: z.uuid(),
    patchId: z
      .string()
      .regex(/^PCH-\d{4,}$/)
      .optional(),
  }),
};
const artifactRef = z.discriminatedUnion("type", [
  z.strictObject({
    ...artifactFields,
    type: z.enum(["markdown", "file", "folder"]),
    path: absolutePathSchema,
  }),
  z.strictObject({
    ...artifactFields,
    type: z.literal("files"),
    paths: z.array(absolutePathSchema).min(1).readonly(),
  }),
]);
export type ArtifactRef = z.infer<typeof artifactRef>;

export const runFileSchema = z.strictObject({
  path: absolutePathSchema,
  change: z.enum(["created", "overwritten"]),
  description: z.string().optional(),
});
export type RunFile = z.infer<typeof runFileSchema>;

export function withRunFile(
  files: readonly RunFile[],
  file: RunFile,
): RunFile[] {
  const updated = files.filter((previous) => previous.path !== file.path);
  updated.push(file);
  return updated;
}

export const runResultFields = {
  runId: z.uuid(),
  value: z
    .json()
    .transform((value): JsonValue => value)
    .optional(),
  files: z.array(runFileSchema).readonly(),
  outputs: z.union(
    outputCheck.options.map((schema) =>
      schema.extend({
        result: z.record(z.string(), artifactRef).readonly(),
        current: z.record(z.string(), artifactRef).readonly(),
      }),
    ),
  ),
};

export const runOutcomeSchema = z
  .strictObject({
    ...runResultFields,
    entryId: entryIdSchema.optional(),
    entryKind: definitionKindSchema.optional(),
    buildId: z.string().min(1).optional(),
    failedStep: z.string().min(1).optional(),
    workDir: absolutePathSchema,
    status: endedRunStatusSchema,
    error: loomErrorDataSchema.optional(),
  })
  .refine(
    ({ status, error }) =>
      (status.reason === "completed") === (error === undefined),
    {
      message: "Only failed or cancelled Runs carry an execution error",
      path: ["error"],
    },
  );
export type RunOutcome = z.infer<typeof runOutcomeSchema>;
