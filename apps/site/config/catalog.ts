import { parse } from "yaml";
import { z } from "zod";

const localized = z.object({ en: z.string().min(1), zh: z.string().min(1) });
const entry = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(1),
  kind: z.enum(["Code", "Agent", "Workflow"]),
  summary: localized,
  input: localized,
  output: localized,
  guide: z.string().startsWith("/"),
});
export type LoomListing = z.infer<typeof entry>;

export function parseCatalog(source: string): LoomListing[] {
  const entries = z.array(entry).parse(parse(source));
  if (new Set(entries.map((item) => item.id)).size !== entries.length)
    throw new Error("Duplicate Loom id in looms.yaml");
  return entries;
}
