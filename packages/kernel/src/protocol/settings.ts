import {
  type ModelPurpose,
  modelPurposeSchema,
} from "@intloom/loom-sdk/framework";
import { effortPlanEntrySchema, runEffortSchema } from "./effort.ts";
import {
  catalogStatusSchema,
  modelRefSchema,
  type ModelRef,
} from "../providers/contracts.ts";
import { z } from "zod";
import {
  localBuildBindingSchema,
  namedLoomBindingSchema,
} from "../installations/contracts.ts";

export const llmModelSchema = z.strictObject({
  id: z.string().trim().min(1),
  capabilities: z
    .strictObject({
      json: z.boolean().optional(),
      tools: z.boolean().optional(),
      toolsWithJson: z.boolean().optional(),
    })
    .optional(),
});
export type LlmModel = z.infer<typeof llmModelSchema>;

export type ModelSelection = LlmModel | ModelRef;
export const selectionSchema = z.union([llmModelSchema, modelRefSchema]);
export const modelSettingsSchema = z.strictObject({
  default: selectionSchema.optional(),
  reasoning: selectionSchema.optional(),
  coding: selectionSchema.optional(),
} satisfies Record<ModelPurpose, z.ZodType>);
export const loomSettingsSchema = modelSettingsSchema.safeExtend({
  workDir: z.string().min(1).optional(),
});
export type ModelSettings = z.infer<typeof modelSettingsSchema>;
export type { ModelPurpose };

export type LoomSettings = z.infer<typeof loomSettingsSchema>;
export const settingsScopeSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("global") }),
  z.strictObject({
    scope: z.literal("project"),
    projectDir: z.string().min(1),
  }),
  z.strictObject({
    scope: z.literal("loom"),
    loom: z.union([localBuildBindingSchema, namedLoomBindingSchema]),
  }),
]);
export type SettingsScope = z.infer<typeof settingsScopeSchema>;

export type EffectiveModels = Partial<
  Record<
    ModelPurpose,
    {
      readonly model: ModelSelection;
      readonly issue?: string | undefined;
      readonly catalogStatus?: z.infer<typeof catalogStatusSchema> | undefined;
      readonly source: SettingsScope["scope"] | "host";
    }
  >
>;
export const effectiveModelsSchema = z.partialRecord(
  modelPurposeSchema,
  z.strictObject({
    model: selectionSchema,
    issue: z.string().optional(),
    catalogStatus: catalogStatusSchema.optional(),
    source: z.enum(["global", "project", "loom", "host"]),
  }),
);
export const workDirectoryChoiceSchema = z.union([
  z.strictObject({
    source: z.enum(["project", "request", "loom"]),
    path: z.string().min(1),
  }),
  z.strictObject({ source: z.enum(["required", "run"]) }),
]);

export type WorkDirectoryChoice = Readonly<
  z.infer<typeof workDirectoryChoiceSchema>
>;

export const resumePreviewSchema = z.strictObject({
  reasoningEffort: runEffortSchema.optional(),
  effortPlan: z.array(effortPlanEntrySchema),
  effectiveModels: effectiveModelsSchema.optional(),
});
