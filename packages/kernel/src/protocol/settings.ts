import { effortPlanEntrySchema, runEffortSchema } from "./effort.ts";
import {
  catalogStatusSchema,
  modelRefSchema,
  type ModelRef,
} from "../providers/contracts.ts";
import { z } from "zod";
import {
  localLoomBindingSchema,
  npmLoomBindingSchema,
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
const legacyPurposes = {
  thinkingLow: "reasoning_low",
  thinkingMedium: "reasoning_medium",
  thinkingHigh: "reasoning_high",
} as const;
export function canonicalPurpose(purpose: RecordedModelPurpose) {
  switch (purpose) {
    case "thinkingLow":
    case "thinkingMedium":
    case "thinkingHigh":
      return legacyPurposes[purpose];
    default:
      return purpose;
  }
}
export const modelSettingsSchema = z
  .strictObject({
    default: selectionSchema.optional(),
    reasoning: selectionSchema.optional(),
    coding: selectionSchema.optional(),
    reasoning_low: selectionSchema.optional(),
    reasoning_medium: selectionSchema.optional(),
    reasoning_high: selectionSchema.optional(),
    thinkingLow: selectionSchema.optional(),
    thinkingMedium: selectionSchema.optional(),
    thinkingHigh: selectionSchema.optional(),
  })
  .refine(
    (layer) =>
      Object.entries(legacyPurposes).every(
        ([key, alias]) => !(key in layer && alias in layer),
      ),
    "Do not configure a legacy purpose together with its replacement",
  );
export const loomSettingsSchema = modelSettingsSchema.safeExtend({
  workDir: z.string().min(1).optional(),
});
export type ModelSettings = z.infer<typeof modelSettingsSchema>;
export type { ModelPurpose } from "@intloom/loom-sdk/framework";
export type RecordedModelPurpose = keyof ModelSettings;

export function selectPurpose(
  required: RecordedModelPurpose,
  effective: EffectiveModels,
): RecordedModelPurpose {
  if (effective[required]) return required;
  const canonical = canonicalPurpose(required);
  for (const key of Object.keys(
    legacyPurposes,
  ) as (keyof typeof legacyPurposes)[]) {
    if (legacyPurposes[key] === canonical)
      return effective[canonical]
        ? canonical
        : effective[key]
          ? key
          : "reasoning";
  }
  return required;
}
export type LoomSettings = z.infer<typeof loomSettingsSchema>;
export const settingsScopeSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("global") }),
  z.strictObject({
    scope: z.literal("project"),
    projectDir: z.string().min(1),
  }),
  z.strictObject({
    scope: z.literal("loom"),
    loom: z.union([localLoomBindingSchema, npmLoomBindingSchema]),
  }),
]);
export type SettingsScope = z.infer<typeof settingsScopeSchema>;

export type EffectiveModels = Partial<
  Record<
    RecordedModelPurpose,
    {
      readonly model: ModelSelection;
      readonly issue?: string | undefined;
      readonly catalogStatus?: z.infer<typeof catalogStatusSchema> | undefined;
      readonly source: SettingsScope["scope"] | "host";
    }
  >
>;
export const effectiveModelsSchema = z.partialRecord(
  modelSettingsSchema.keyof(),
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
