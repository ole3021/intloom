import { code } from "@intloom/loom-sdk";
import { z } from "zod";

export const inputSchema = z.strictObject({
  vendors: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1),
        monthly: z.number().nonnegative(),
        setup: z.number().nonnegative(),
        secure: z.boolean(),
      }),
    )
    .refine(
      (vendors) =>
        new Set(vendors.map((vendor) => vendor.id)).size === vendors.length,
      "Vendor IDs must be unique.",
    ),
  seats: z.number().int().positive(),
  budget: z.number().nonnegative(),
  securityRequired: z.boolean(),
});

export const outputSchema = z.strictObject({
  status: z.enum(["recommended", "rejected"]),
  recommendedId: z.string().nullable(),
  reason: z.string(),
  vendors: z.array(
    z.strictObject({
      id: z.string(),
      sourceId: z.string(),
      annualCost: z.number(),
      eligible: z.boolean(),
      risks: z.array(z.string()),
    }),
  ),
  limitations: z.array(z.string()),
});

export default code({
  inputSchema,
  outputSchema,
  async fn(input, context) {
    const vendors = input.vendors.map((vendor) => {
      const annualCost =
        Math.round((vendor.monthly * input.seats * 12 + vendor.setup) * 100) /
        100;
      const risks = [];
      if (annualCost > input.budget)
        risks.push("Exceeds the first-year budget.");
      if (!vendor.secure)
        risks.push(
          input.securityRequired
            ? "Required security condition is not satisfied."
            : "Security condition is not satisfied; accepted only because it is optional.",
        );
      return {
        id: vendor.id,
        sourceId: vendor.id,
        annualCost,
        eligible:
          annualCost <= input.budget &&
          (!input.securityRequired || vendor.secure),
        risks,
      };
    });
    const selected = vendors
      .filter((vendor) => vendor.eligible)
      .sort(
        (a, b) =>
          a.annualCost - b.annualCost ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )[0];
    const result = {
      status: selected ? ("recommended" as const) : ("rejected" as const),
      recommendedId: selected?.id ?? null,
      reason: selected
        ? "Lowest first-year cost among vendors satisfying the supplied budget and security requirements."
        : "No vendor satisfies the supplied budget and security requirements; recommendation rejected.",
      vendors,
      limitations: [
        "Synthetic experimental data; no external vendor verification.",
        "Taxes are excluded.",
        "Costs cover the first year and use the same supplied currency unit.",
      ],
    };
    const markdown = [
      "# Vendor recommendation",
      "",
      `Status: ${result.status}`,
      `Recommended source ID: ${result.recommendedId ?? "none"}`,
      result.reason,
      "",
      "## Vendor costs and risks",
      "",
      ...vendors.map(
        (vendor) =>
          `- Source ID ${JSON.stringify(vendor.sourceId)}: first-year cost ${vendor.annualCost.toFixed(2)}; eligible: ${vendor.eligible}; risks: ${vendor.risks.join(" ") || "None identified by the supplied rules."}`,
      ),
      "",
      "## Limitations",
      "",
      ...result.limitations.map((limitation) => `- ${limitation}`),
      "",
    ].join("\n");
    await context.fs.save({
      path: "report.json",
      content: JSON.stringify(result, null, 2) + "\n",
    });
    await context.fs.save({ path: "report.md", content: markdown });
    return result;
  },
});
