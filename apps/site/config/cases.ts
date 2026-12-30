import { basename } from "node:path";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import type { LoomListing } from "./catalog.ts";

const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const text = z.string().trim().min(1);
const localized = z.strictObject({ en: text, zh: text });
const value = z.union([text, localized]);
const stage = z.strictObject({
  id,
  title: localized,
  input: localized,
  plain: localized,
  loom: localized,
  change: z
    .strictObject({
      label: localized,
      before: value,
      after: value,
      verdict: localized,
      note: localized,
    })
    .optional(),
});
const scenario = z.strictObject({
  id,
  name: localized,
  subtitle: localized.optional(),
  context: localized,
  questions: z.array(localized).optional(),
  stages: z.array(stage).min(1),
  conclusion: z
    .array(z.strictObject({ label: localized, text: localized }))
    .min(1),
});
const result = z.strictObject({
  label: localized,
  plain: value,
  loom: value,
  featured: z.boolean().optional(),
  note: localized.optional(),
});
const article = z.strictObject({
  loomId: id,
  version: text,
  title: localized,
  intro: localized,
  summary: localized,
  scope: localized,
  featuredStage: id.optional(),
  conditions: z.strictObject({
    summary: localized,
    details: z.array(localized).optional(),
  }),
  scenarios: z.array(scenario).min(1),
  resultsTitle: localized,
  results: z.array(result).min(1),
  closingTitle: localized,
});

export type Localized = z.infer<typeof localized>;
export type CaseStage = z.infer<typeof stage>;
export type CaseScenario = z.infer<typeof scenario>;
export type CaseResult = z.infer<typeof result>;
export type CaseStudy = z.infer<typeof article> & {
  id: string;
  loomTitle: string;
  currentVersion: string;
};
export type CaseSummary = Pick<
  CaseStudy,
  | "id"
  | "loomId"
  | "loomTitle"
  | "currentVersion"
  | "version"
  | "title"
  | "summary"
  | "scope"
  | "featuredStage"
> & { featured: CaseResult | undefined; featuredStep: number | undefined };

export function readCases(
  files: string[],
  catalog: LoomListing[],
): CaseStudy[] {
  const cases: CaseStudy[] = [];
  for (const file of files) {
    if (file.endsWith(".draft.yaml")) continue;
    const slug = basename(file, ".yaml");
    if (!id.safeParse(slug).success || ["index", "top", "main"].includes(slug))
      throw new Error(`Invalid case filename: ${file}`);
    const source: unknown = parse(readFileSync(file, "utf8"));
    const checked = article.safeParse(source);
    if (!checked.success) throw new Error(`${file}: ${checked.error.message}`);
    const data = checked.data;
    const loom = catalog.find((l) => l.id === data.loomId);
    if (!loom) throw new Error(`${file}: unknown Loom ${data.loomId}`);
    const anchors = new Set([
      "top",
      "main",
      "start",
      "method",
      "compare",
      "findings",
      "criteria",
    ]);
    const stages = data.scenarios.flatMap((s) => s.stages);
    for (const stage of stages) anchors.add(`panel-${stage.id}`);
    for (const { id } of [...data.scenarios, ...stages]) {
      if (anchors.has(id))
        throw new Error(`${file}: duplicate or reserved anchor ${id}`);
      anchors.add(id);
    }
    if (data.featuredStage && !stages.some((s) => s.id === data.featuredStage))
      throw new Error(`${file}: unknown featured stage ${data.featuredStage}`);
    if (data.results.filter((r) => r.featured).length > 1)
      throw new Error(`${file}: only one featured result is allowed`);
    cases.push({
      ...data,
      id: slug,
      loomTitle: loom.title,
      currentVersion: loom.version,
    });
  }
  return cases;
}
