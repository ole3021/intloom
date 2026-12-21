import { readProject, type Project } from "./read.ts";
import { resolveReference, type ResolvedReference } from "./resolve.ts";
import type { CompilerIssue } from "../contracts.ts";
import { gt, compare } from "semver";
import { singleEntryId, type CompiledEntry } from "@intloom/loom-sdk/framework";

export interface SourceEntry
  extends Pick<CompiledEntry, "name" | "description" | "output"> {
  entry: ResolvedReference;
  fromEntryInput?: ResolvedReference;
}
export interface SourcePackage extends Project {
  entries: Record<string, SourceEntry>;
  agent: ResolvedReference | undefined;
  migrations: Record<string, ResolvedReference>;
}
export async function resolveSource(
  root: string,
): Promise<{ project: SourcePackage } | { issues: CompilerIssue[] }> {
  const diagnostics: CompilerIssue[] = [];
  const project = await readProject(root, diagnostics);
  if (!project || diagnostics.length) return { issues: diagnostics };
  const entries: Record<string, SourceEntry> = Object.create(null);
  const { manifest } = project;
  const declared = manifest.entries ?? {
    [singleEntryId]: {
      entry: manifest.entry,
      fromEntryInput: manifest.fromEntryInput,
      output: manifest.output,
    },
  };
  for (const [id, raw] of Object.entries(declared)) {
    const {
      entry: path,
      fromEntryInput: adapter,
      ...fields
    } = typeof raw === "string" ? { entry: raw, output: {} } : raw;
    if (!path) continue;
    const entry = await resolveReference(
      root,
      path,
      manifest.entries ? ["entries", id] : "entry",
      diagnostics,
    );
    const fromEntryInput = adapter
      ? await resolveReference(
          root,
          adapter,
          manifest.entries
            ? ["entries", id, "fromEntryInput"]
            : "fromEntryInput",
          diagnostics,
        )
      : undefined;
    if (entry)
      entries[id] = {
        ...fields,
        entry,
        ...(fromEntryInput && { fromEntryInput }),
      };
  }
  const agent = project.manifest.agent
    ? await resolveReference(root, project.manifest.agent, "agent", diagnostics)
    : undefined;
  const migrations: Record<string, ResolvedReference> = {};
  const declarations = project.manifest.migrations ?? {};
  for (const [version, path] of Object.entries(declarations).sort(([a], [b]) =>
    compare(a, b),
  )) {
    if (gt(version, project.package.version)) {
      diagnostics.push({
        code: "INVALID_DECLARATION",
        file: "loom.yaml",
        path: ["migrations", version],
        message: `Migration ${version} exceeds the package version ${project.package.version}`,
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
  return { project: { ...project, entries, agent, migrations } };
}
