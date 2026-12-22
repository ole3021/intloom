import { readSource, type SourceMetadata } from "./read.ts";
import { resolveReference, type ResolvedReference } from "./resolve.ts";
import type { CompilerIssue } from "../contracts.ts";
import { gt, compare } from "semver";
import { singleEntryId, type CompiledEntry } from "@intloom/loom-sdk/framework";

export interface SourceEntry
  extends Pick<CompiledEntry, "name" | "description" | "output"> {
  entry: ResolvedReference;
  mapInput?: ResolvedReference;
}
export interface SourcePackage extends SourceMetadata {
  entries: Record<string, SourceEntry>;
  agent: ResolvedReference | undefined;
  migrations: Record<string, ResolvedReference>;
}
export async function resolveSource(
  root: string,
): Promise<{ source: SourcePackage } | { issues: CompilerIssue[] }> {
  const diagnostics: CompilerIssue[] = [];
  const metadata = await readSource(root, diagnostics);
  if (!metadata || diagnostics.length) return { issues: diagnostics };
  const entries: Record<string, SourceEntry> = Object.create(null);
  const { declaration } = metadata;
  const declared = declaration.entries ?? {
    [singleEntryId]: {
      entry: declaration.entry,
      mapInput: declaration.mapInput,
      output: declaration.output,
    },
  };
  for (const [id, raw] of Object.entries(declared)) {
    const {
      entry: path,
      mapInput: adapter,
      ...fields
    } = typeof raw === "string" ? { entry: raw, output: {} } : raw;
    if (!path) continue;
    const entry = await resolveReference(
      root,
      path,
      declaration.entries ? ["entries", id] : "entry",
      diagnostics,
    );
    const mapInput = adapter
      ? await resolveReference(
          root,
          adapter,
          declaration.entries ? ["entries", id, "mapInput"] : "mapInput",
          diagnostics,
        )
      : undefined;
    if (entry)
      entries[id] = {
        ...fields,
        entry,
        ...(mapInput && { mapInput }),
      };
  }
  const agent = declaration.agent
    ? await resolveReference(root, declaration.agent, "agent", diagnostics)
    : undefined;
  const migrations: Record<string, ResolvedReference> = {};
  const declarations = declaration.migrations ?? {};
  for (const [version, path] of Object.entries(declarations).sort(([a], [b]) =>
    compare(a, b),
  )) {
    if (gt(version, metadata.package.version)) {
      diagnostics.push({
        code: "INVALID_DECLARATION",
        file: "loom.yaml",
        path: ["migrations", version],
        message: `Migration ${version} exceeds the package version ${metadata.package.version}`,
      });
      continue;
    }
    const reference = await resolveReference(
      root,
      path,
      ["migrations", version],
      diagnostics,
    );
    if (reference) migrations[version] = reference;
  }
  if (diagnostics.length) return { issues: diagnostics };
  return { source: { ...metadata, entries, agent, migrations } };
}
