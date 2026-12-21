import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { requiresFormat2 } from "@intloom/loom-sdk/framework";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { CompilerIssue } from "./contracts.ts";
import { inspect, type Inspection } from "./components/inspect.ts";
import { compile, emittedModules } from "./typescript/program.ts";
import { checkImports } from "./typescript/imports.ts";
import { fileOperations } from "./typescript/file-operations.ts";
import { checkDeclarations } from "./typescript/declarations.ts";
import { createPackage } from "./output/manifest.ts";
import { inventory } from "./output/inventory.ts";
import { packagePath } from "./project/resolve.ts";
import { collectResources } from "./resources/collect.ts";
import type { SourcePackage } from "./project/source.ts";
export interface SourceAnalysis extends Inspection {
  fileOperations: Awaited<ReturnType<typeof fileOperations>>;
  modules: string[];
  sourceFiles: Map<string, string>;
  resources: string[];
  copied: Set<string>;
  initialFiles: Awaited<ReturnType<typeof inventory>>;
}
export async function analyzeSource(
  project: SourcePackage,
  scratch: string,
): Promise<{ analysis: SourceAnalysis } | { issues: CompilerIssue[] }> {
  const { entries, agent, root } = project;
  const diagnostics: CompilerIssue[] = [];
  const stage = join(scratch, "package");
  await mkdir(stage);
  await compile(project, scratch, stage, diagnostics);
  if (diagnostics.length) return { issues: diagnostics };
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
  const resources = await collectResources(
    root,
    stage,
    [...introduction, ...project.manifest.resources],
    excluded,
    diagnostics,
    copied,
  );
  if (diagnostics.length) return { issues: diagnostics };
  const metadata = createPackage(project);
  if (project.manifest.entries) {
    const facade = Object.entries(entries)
      .map(
        ([id, { entry }]) =>
          `export { ${entry.export} as ${id} } from ${JSON.stringify(entry.module)};\n`,
      )
      .join("");
    const target = metadata.exports["."];
    for (const path of [target.import, target.types])
      await writeFile(join(stage, path), facade, { flag: "wx" });
    modules.push(join(stage, target.import));
    sourceFiles.set(join(stage, target.import), join(root, "loom.yaml"));
  }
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
  const publicTypes = await checkDeclarations(
    project,
    stage,
    metadata.exports["."].types,
    declarations,
    diagnostics,
  );
  if (!publicTypes) return { issues: diagnostics };
  const initialFiles = await inventory(stage);
  const inspected = await inspect(stage, scratch, modules, {
    entries,
    named: !!project.manifest.entries,
    agent,
    migrations: project.migrations,
  });
  for (const item of inspected.diagnostics)
    diagnostics.push(
      item.file
        ? { ...item, file: sourceFiles.get(item.file) ?? item.file }
        : item,
    );
  if (diagnostics.length) return { issues: diagnostics };
  for (const [id, info] of Object.entries(inspected.entries)) {
    if (
      project.manifest.schemaVersion === "0.6" &&
      requiresFormat2(info.definition)
    )
      diagnostics.push({
        code: "UNSUPPORTED_SCHEMA_FEATURE",
        file: "loom.yaml",
        path: ["schemaVersion"],
        message:
          "Workflow ask Steps and the Agent askUser tool require schemaVersion 0.7",
      });
    if (
      project.manifest.entries &&
      info.entryKind !== "code" &&
      Object.keys(entries[id]?.output ?? {}).length
    )
      diagnostics.push({
        code: "INVALID_DECLARATION",
        file: "loom.yaml",
        path: ["entries", id, "output"],
        message: "Static output declarations require a Code entry",
      });
  }
  if (diagnostics.length) return { issues: diagnostics };
  await publicTypes.checkInputSchemas(inspected.entries);
  if (diagnostics.length) return { issues: diagnostics };
  return {
    analysis: {
      ...inspected,
      fileOperations: await fileOperations(modules),
      modules,
      sourceFiles,
      copied,
      initialFiles,
      resources,
    },
  };
}
