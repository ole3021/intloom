import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

const text = z.string().trim().min(1);
const localized = z.object({ en: text, zh: text });
const requirements = {
  requiresModel: z.boolean().optional(),
  model: localized.optional(),
  network: localized.optional(),
};
const operation = z.strictObject({
  entryId: text,
  name: localized,
  description: localized,
  ...requirements,
});
const external = z.strictObject({
  kind: z.literal("external"),
  repo: z.string().regex(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  packageName: text,
  version: text,
  availability: localized,
});
const entry = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: text,
  source: external.optional(),
  components: z
    .array(z.enum(["Code", "Agent", "Workflow", "Skill"]))
    .min(1)
    .optional(),
  summary: localized,
  fit: localized.optional(),
  input: localized,
  output: localized,
  operations: z.array(operation).min(1).optional(),
  how: localized.optional(),
  privacy: localized,
  start: localized,
  trial: z.boolean().optional(),
  command: z.object({ text, directory: localized }).optional(),
  requirements: localized,
  ...requirements,
  technical: localized,
  guide: z
    .string()
    .regex(/^\/[\w-]+(?:\/[\w-]+)*\/?$/)
    .optional(),
});
const manifest = z.object({
  name: z.string().startsWith("@intloom/"),
  version: text,
  private: z.literal(false),
});
export type LoomListing = ReturnType<typeof parseCatalog>[number];

export function parseCatalog(source: string) {
  const entries = z.array(entry).parse(parse(source));
  if (new Set(entries.map((item) => item.id)).size !== entries.length)
    throw new Error("Duplicate Loom id in looms.yaml");
  return entries.map((item) => {
    const { id, source, operations = [] } = item;
    if (new Set(operations.map((op) => op.entryId)).size !== operations.length)
      throw new Error(`Duplicate operation in ${id}`);
    const shared = item.requiresModel !== undefined;
    const valid = [item, ...operations].every((row) => {
      const present = row === item ? shared : !shared;
      return (
        (row.requiresModel !== undefined) === present &&
        !!row.network === present &&
        (!row.model || row.requiresModel)
      );
    });
    if (!valid || (!shared && !operations.length))
      throw new Error(
        `Specify model and network requirements once or per operation in ${id}`,
      );

    if (source) {
      if (item.guide)
        throw new Error(`External guide comes from the pinned README in ${id}`);
      return {
        ...item,
        components: item.components ?? [],
        packageName: source.packageName,
        version: source.version,
        guide: `${source.repo}/blob/${source.commit}/README.md`,
      };
    }
    if (!item.guide || !item.components)
      throw new Error(`Missing example guide or components in ${id}`);
    const file = new URL(
      `../../../examples/${id}/package.json`,
      import.meta.url,
    );
    const { name, version } = manifest.parse(
      JSON.parse(readFileSync(file, "utf8")),
    );
    return {
      ...item,
      components: item.components,
      guide: item.guide,
      packageName: name,
      version,
    };
  });
}
