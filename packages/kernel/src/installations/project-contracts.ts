import {
  absolutePathSchema,
  unsealedLoomSchema,
  loomIdSchema,
} from "@intloom/loom-sdk/framework";
import { validRange } from "semver";
import { z } from "zod";
import { modelSettingsSchema } from "../protocol/settings.ts";
import { projectProvidersSchema } from "../providers/contracts.ts";
import { namedLoomBindingSchema } from "./contracts.ts";

const versionRange = z
  .string()
  .trim()
  .min(1)
  .refine((value) => validRange(value) !== null, {
    message: "Expected an npm semantic version or version range",
  });
export const projectFileSchema = z
  .string()
  .regex(
    /^file:(?!\/|[A-Za-z]:)(?=\S)[^\\\0\r\n]+$/,
    "Expected a build directory relative to the project root, e.g. file:../notes/dist",
  );
export const projectConfigSchema = z.strictObject({
  approvedFileOperations: z
    .record(loomIdSchema, unsealedLoomSchema.shape.fileOperations.unwrap())
    .optional(),
  models: modelSettingsSchema.optional(),
  providers: projectProvidersSchema.optional(),
  schemaVersion: z.literal("0.6"),
  looms: z.record(loomIdSchema, z.union([versionRange, projectFileSchema])),
});
const root = z.strictObject({ projectDir: z.string().min(1) });
export const projectRequestSchema = z.union([
  root.extend({ action: z.literal("init") }),
  root.extend({ action: z.literal("status") }),
  root.extend({ action: z.literal("remove"), name: loomIdSchema }),
  root.extend({
    action: z.literal("add"),
    directory: absolutePathSchema,
    confirm: z.boolean().optional(),
  }),
  root.extend({
    action: z.literal("add"),
    name: loomIdSchema,
    range: versionRange.optional(),
    confirm: z.boolean().optional(),
  }),
]);
export const projectResultSchema = root.extend({
  status: z.enum([
    "created",
    "ready",
    "removed",
    "added",
    "confirmation-required",
  ]),
  config: projectConfigSchema,
  loom: namedLoomBindingSchema.optional(),
  existingPaths: z.array(z.string()).optional(),
  fileOperations: unsealedLoomSchema.shape.fileOperations,
});
export type ProjectRequest = z.input<typeof projectRequestSchema>;
export type ProjectResult = z.output<typeof projectResultSchema>;
