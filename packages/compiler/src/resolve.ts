import { readProject, type Project } from "./project/read.ts";
import { resolveReference, type ResolvedReference } from "./project/resolve.ts";
import type { CompilerIssue } from "./contracts.ts";
export interface SourcePackage extends Project {
  entry: ResolvedReference;
  agent: ResolvedReference | undefined;
  fromEntryInput: ResolvedReference | undefined;
}
export async function resolve(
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
  if (!entry || diagnostics.length) return { issues: diagnostics };
  return { project: { ...project, entry, agent, fromEntryInput } };
}
