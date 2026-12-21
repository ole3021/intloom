import { readProject, type Project } from "./read.ts";
import { resolveReference, type ResolvedReference } from "./resolve.ts";
import type { CompilerIssue } from "../contracts.ts";
import { gt, compare } from "semver";
export interface SourcePackage extends Project {
  entry: ResolvedReference;
  agent: ResolvedReference | undefined;
  fromEntryInput: ResolvedReference | undefined;
  migrations: Record<string, ResolvedReference>;
}
export async function resolveSource(
  root: string,
): Promise<{ project: SourcePackage } | { issues: CompilerIssue[] }> {
  const diagnostics: CompilerIssue[] = [];
  const project = await readProject(root, diagnostics);
  if (!project || diagnostics.length) return { issues: diagnostics };
  const entry = await resolveReference(
    root,
    project.manifest.entry,
    "entry",
    diagnostics,
  );
  const agent = project.manifest.agent
    ? await resolveReference(root, project.manifest.agent, "agent", diagnostics)
    : undefined;
  const fromEntryInput = project.manifest.fromEntryInput
    ? await resolveReference(
        root,
        project.manifest.fromEntryInput,
        "fromEntryInput",
        diagnostics,
      )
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
  if (!entry || diagnostics.length) return { issues: diagnostics };
  return { project: { ...project, entry, agent, fromEntryInput, migrations } };
}
