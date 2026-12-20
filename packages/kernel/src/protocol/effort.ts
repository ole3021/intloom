import { compiledAgentSchema } from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { effortSchema, catalogStatusSchema } from "../providers/contracts.ts";

export const effortChoiceSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("fixed"), value: effortSchema }),
  z.strictObject({ mode: z.literal("author") }),
  z.strictObject({ mode: z.literal("service_default") }),
]);
export type EffortChoice = z.infer<typeof effortChoiceSchema>;

export const runEffortSchema = z
  .strictObject({
    all: effortChoiceSchema.optional(),
    steps: z.record(z.string().min(1), effortChoiceSchema).optional(),
  })
  .refine(
    ({ all, steps }) =>
      all !== undefined ||
      (steps !== undefined && Object.keys(steps).length > 0),
    "Select a Run or Step effort",
  );
export type RunEffort = z.infer<typeof runEffortSchema>;

const source = z.enum(["run", "step"]);
const [fixed, author, service] = effortChoiceSchema.options;
export const effortPlanEntrySchema = compiledAgentSchema.extend({
  step: z.string().optional(),
  setting: z
    .strictObject({
      source: z.enum(["global", "project", "loom", "host"]),
      value: effortSchema.nullable(),
    })
    .optional(),
  choice: z
    .discriminatedUnion("mode", [
      fixed.extend({ source }),
      author.extend({ source }),
      service.extend({ source }),
    ])
    .optional(),
  effective: z.strictObject({
    source: z.enum(["step", "run", "settings", "agent", "service_default"]),
    value: effortSchema.optional(),
  }),
  choices: z.array(effortSchema).optional(),
  catalogStatus: catalogStatusSchema.optional(),
  warning: z
    .enum(["unknown_effort", "unknown_suggestion", "unsupported_suggestion"])
    .optional(),
  issue: z
    .enum(["missing_model", "unsupported_effort", "unsupported_adapter"])
    .optional(),
});
export type EffortPlanEntry = z.infer<typeof effortPlanEntrySchema>;
