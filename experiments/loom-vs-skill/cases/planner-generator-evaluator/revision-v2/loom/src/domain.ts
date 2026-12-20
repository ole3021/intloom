import { z } from "zod";
import type { CodeContext } from "@intloom/loom-sdk";
export const inputSchema = z.object({
  goal: z.string().min(1),
  workDir: z.string().startsWith("/"),
  seats: z.number().int().positive(),
  budget: z.number().positive(),
  securityRequired: z.boolean(),
  vendors: z
    .array(
      z.object({
        id: z.string(),
        monthly: z.number().nonnegative(),
        setup: z.number().nonnegative(),
        secure: z.boolean(),
      }),
    )
    .min(1)
    .readonly(),
});
export const planSchema = z.object({
  criteria: z.array(z.enum(["cost", "security", "budget"])),
  approach: z.string(),
});
export const draftSchema = z.object({
  recommendation: z
    .string()
    .describe("Exactly one supplied vendor ID, not prose or approval status."),
  annualCosts: z.array(z.object({ id: z.string(), total: z.number() })),
  risks: z.array(z.string()),
  rationale: z.string(),
  assumptions: z.array(z.string()),
  sources: z.array(z.string()),
  criteriaCovered: z.array(z.enum(["cost", "security", "budget"])),
});
export const reviewSchema = z.object({
  passed: z.boolean(),
  issues: z.array(z.string()),
  score: z.number().min(1).max(5),
});
export type Input = z.infer<typeof inputSchema>;
export type Draft = z.infer<typeof draftSchema>;
export const instructions =
  "Follow the professional contract. Return only JSON matching the requested schema. Independent review is an opinion and cannot override arithmetic or hard requirements.";
export function prompt(role: string, input: Input, prior: unknown = null) {
  return JSON.stringify({ role, input, prior });
}
export async function deliver(
  value: {
    input: Input;
    plan: z.infer<typeof planSchema>;
    draft: Draft;
    review: z.infer<typeof reviewSchema>;
  },
  ctx: Pick<CodeContext, "fs">,
) {
  const { input, plan, draft, review } = value;
  for (const c of ["cost", "security", "budget"] as const)
    if (!plan.criteria.includes(c) || !draft.criteriaCovered.includes(c))
      throw new Error("ACCEPTANCE: missing required criterion");
  const costs = input.vendors.map((v) => ({
    id: v.id,
    total: input.seats * v.monthly * 12 + v.setup,
  }));
  const eligible = costs
    .filter(
      (c) =>
        c.total <= input.budget &&
        (!input.securityRequired ||
          input.vendors.find((v) => v.id === c.id)?.secure),
    )
    .sort((a, b) => a.total - b.total);
  if (!eligible.length || draft.recommendation !== eligible[0]!.id)
    throw new Error("ACCEPTANCE: ineligible recommendation");
  if (
    draft.annualCosts.length !== costs.length ||
    costs.some(
      (c) => draft.annualCosts.find((d) => d.id === c.id)?.total !== c.total,
    )
  )
    throw new Error("ACCEPTANCE: incorrect annual cost");
  if (
    costs.some((c) => !draft.sources.includes(c.id)) ||
    draft.risks.length === 0 ||
    !draft.assumptions.some((a) => a.toLowerCase().includes("synthetic")) ||
    !draft.assumptions.some((a) => a.toLowerCase().includes("tax"))
  )
    throw new Error("ACCEPTANCE: insufficient evidence or disclosure");
  if (!review.passed || review.issues.length > 0)
    throw new Error("ACCEPTANCE: independent reviewer rejected");
  const report = `# Procurement recommendation\n\nRecommend **${draft.recommendation}**.\n\n${draft.rationale}\n\n## Annual costs\n${draft.annualCosts.map((c) => `- ${c.id}: ${c.total}`).join("\n")}\n\n## Risks\n${draft.risks.map((x) => "- " + x).join("\n")}\n\n## Assumptions\n${draft.assumptions.map((x) => "- " + x).join("\n")}\n\nSources: ${draft.sources.join(", ")}\n`;
  await ctx.fs.save({ path: input.workDir + "/report.md", content: report });
  await ctx.fs.save({
    path: input.workDir + "/delivery.json",
    content: JSON.stringify(draft),
  });
  return { accepted: true, artifact: "report.md", reviewScore: review.score };
}
