import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CompilerIssue } from "../contracts.ts";
import { createManifest } from "./manifest.ts";
import { artifactChange, inventory } from "./inventory.ts";
import { collectResources } from "../resources/collect.ts";
import { collectSkills } from "../resources/skills.ts";
import type { SourceAnalysis } from "../analyze-source.ts";
import type { SourcePackage } from "../source/package.ts";
export async function assemble(
  sourcePackage: SourcePackage,
  inspected: SourceAnalysis,
  scratch: string,
) {
  const { root } = sourcePackage;
  const { resources, copied, sourceFiles } = inspected;
  const stage = join(scratch, "package");
  const excluded = [scratch, join(root, "dist")];
  const diagnostics: CompilerIssue[] = [];
  const groups = inspected.skillGroups.map((group) => ({
    ...group,
    file: sourceFiles.get(group.file) ?? group.file,
  }));
  const skills = await collectSkills(root, groups, diagnostics);
  const skillResources = await collectResources(
    root,
    stage,
    skills.map((skill) => skill.path),
    excluded,
    diagnostics,
    copied,
  );
  if (diagnostics.length) return { issues: diagnostics } as const;
  const files = await inventory(stage);
  const change = artifactChange(
    "initial",
    inspected.initialFiles,
    files,
    copied,
  );
  if (change) return { issues: [change] } as const;
  const manifest = createManifest(
    sourcePackage,
    inspected,
    skills,
    [...new Set([...resources, ...skillResources])].sort(),
    files,
  );
  await writeFile(
    join(stage, "loom.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return { packageDir: stage, manifest } as const;
}
