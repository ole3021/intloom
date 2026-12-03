import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { CompilerIssue } from "./contracts.ts";
import { inspect, type Inspection } from "./components/inspect.ts";
import { checkImports, compile, emittedModules } from "./typescript.ts";
import { checkDeclarations } from "./declarations.ts";
import { createPackage } from "./output/manifest.ts";
import { packagePath } from "./project/resolve.ts";
import { collectResources } from "./resources/collect.ts";
import type { SourcePackage } from "./resolve.ts";
export interface SourceAnalysis extends Inspection {
  entryKind: NonNullable<Inspection["entryKind"]>;
  modules: string[];
  sourceFiles: Map<string, string>;
  resources: string[];
  copied: Set<string>;
}
export async function analyzeSource(
  project: SourcePackage,
  scratch: string,
): Promise<{ analysis: SourceAnalysis } | { issues: CompilerIssue[] }> {
  const { entry, agent, fromEntryInput, root } = project;
  const diagnostics: CompilerIssue[] = [];
  const stage = join(scratch, "package");
  await mkdir(stage);
  const compiled = await compile(
    project,
    scratch,
    stage,
    entry,
    agent,
    fromEntryInput,
    diagnostics,
  );
  if (!compiled) return { issues: diagnostics };
  const declarationSources = compiled.declarations;
  await rm(join(stage, basename(scratch)), { recursive: true, force: true });
  const modules = await emittedModules(stage);
  const sourceFiles = new Map<string, string>();
  const output = join(root, "dist");
  for (const module of modules) {
    const mapFile = `${module}.map`;
    const map: { sourceRoot?: string; sources: string[] } = JSON.parse(
      await readFile(mapFile, "utf8"),
    );
    const sources = map.sources.map((source) =>
      resolve(dirname(module), map.sourceRoot ?? "", source),
    );
    if (sources[0]) sourceFiles.set(module, sources[0]);
    // Fix the source locations for the published layout, not the scratch layout.
    const destination = dirname(join(output, relative(stage, module)));
    map.sources = sources.map((source) =>
      packagePath(relative(destination, source)),
    );
    map.sourceRoot = "";
    await writeFile(mapFile, JSON.stringify(map));
  }
  const copied = new Set<string>();
  const excluded = [scratch, output];
  const introduction = (await readdir(root)).filter(
    (name) =>
      name === "README.md" || /^licen[cs]e(?:\.(?:md|txt))?$/i.test(name),
  );
  for (const declaration of declarationSources) {
    const module = join(
      stage,
      declaration.replace(/\.d\.mts$/, ".mjs").replace(/\.d\.ts$/, ".js"),
    );
    const source = sourceFiles.get(module);
    // JavaScript consumers use the authored sidecar, not TypeScript's inference.
    if (source && /\.(?:js|mjs)$/.test(source))
      await rm(join(stage, declaration), { force: true });
  }
  await collectResources(
    root,
    stage,
    declarationSources,
    excluded,
    diagnostics,
    copied,
  );
  const resources = await collectResources(
    root,
    stage,
    [...introduction, ...project.manifest.resources],
    excluded,
    diagnostics,
    copied,
  );
  if (diagnostics.length) return { issues: diagnostics };
  const metadata = createPackage(project, entry);
  await writeFile(
    join(stage, "package.json"),
    `${JSON.stringify(metadata, null, 2)}\n`,
  );
  await checkImports(project, stage, modules, sourceFiles, diagnostics);
  const declarations = new Map<string, string>();
  for (const [module, source] of sourceFiles)
    declarations.set(
      module.replace(/\.mjs$/, ".d.mts").replace(/\.js$/, ".d.ts"),
      source,
    );
  for (const local of declarationSources)
    declarations.set(join(stage, local), join(root, local));
  await checkDeclarations(
    project,
    stage,
    metadata.exports["."].types,
    declarations,
    compiled.explanation,
    diagnostics,
  );
  if (diagnostics.length) return { issues: diagnostics };
  const inspected = await inspect(stage, scratch, modules, {
    entry,
    agent,
    fromEntryInput,
  });
  for (const item of inspected.diagnostics)
    diagnostics.push(
      item.file
        ? { ...item, file: sourceFiles.get(item.file) ?? item.file }
        : item,
    );
  if (!inspected.entryKind || diagnostics.length)
    return { issues: diagnostics };
  return {
    analysis: {
      ...inspected,
      entryKind: inspected.entryKind,
      modules,
      sourceFiles,
      copied,
      resources,
    },
  };
}
