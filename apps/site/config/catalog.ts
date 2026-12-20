import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

const localized = z.object({ en: z.string().min(1), zh: z.string().min(1) });
const entry = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(1),
  components: z.array(z.enum(["Code", "Agent", "Workflow", "Skill"])).min(1),
  requiresModel: z.boolean(),
  summary: localized,
  input: localized,
  output: localized,
  guide: z.string().startsWith("/"),
});
const manifest = z.object({
  name: z.string().startsWith("@intloom/"),
  private: z.literal(false),
});
export type LoomListing = ReturnType<typeof parseCatalog>[number];

export function parseCatalog(source: string) {
  const entries = z.array(entry).parse(parse(source));
  if (new Set(entries.map((item) => item.id)).size !== entries.length)
    throw new Error("Duplicate Loom id in looms.yaml");
  return entries.map((item) => {
    const file = new URL(
      `../../../examples/${item.id}/package.json`,
      import.meta.url,
    );
    const { name } = manifest.parse(JSON.parse(readFileSync(file, "utf8")));
    return {
      ...item,
      packageName: name,
    };
  });
}
