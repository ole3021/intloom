import { agent } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().trim().min(1);
const skill = ["./skills/meeting-minutes"];
const analysisSchema = z
  .strictObject({
    valid: z.boolean(),
    type: z.enum(["action", "review", "sync", "exploration"]).nullable(),
    reason: text,
  })
  .refine(
    ({ valid, type }) => valid === (type !== null),
    "Only a valid source has a meeting type",
  );
const draftSchema = z.strictObject({
  title: text,
  bullets: z.array(text).min(1),
  sections: z
    .array(z.strictObject({ heading: text, points: z.array(text).min(1) }))
    .min(1),
});
const reviewSchema = z
  .strictObject({
    passed: z.boolean(),
    issues: z.array(
      z.strictObject({ problem: text, basis: text, revision: text }),
    ),
  })
  .refine(
    ({ passed, issues }) => passed === (issues.length === 0),
    "A failed review must include its issues",
  );

export const analyst = agent({
  modelPurpose: "reasoning",
  modelOptions: { reasoningEffort: "low" },
  instructions:
    "Decide whether the supplied original contains a real meeting and select the best minutes type. Give a brief reason. Use null for the type of an invalid source.",
  skills: skill,
  resultSchema: analysisSchema,
});
export const writer = agent({
  instructions:
    "Draft minutes from the full original in the selected type. Include a title, detailed sections and a short set of bullets from the same draft. If a prior draft and review issues are supplied, revise it against the original.",
  skills: skill,
  resultSchema: draftSchema,
});
export const reviewer = agent({
  modelPurpose: "reasoning",
  modelOptions: { reasoningEffort: "medium" },
  instructions:
    "Independently compare the supplied draft, including every highlight, against the entire original. Return a passing review only if it is faithful and complete enough to deliver. Otherwise describe the changes needed.",
  skills: skill,
  resultSchema: reviewSchema,
});

export type Draft = z.output<typeof draftSchema>;
