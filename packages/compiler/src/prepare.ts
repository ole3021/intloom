import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { CompiledLoom, Diagnostic } from "@intloom/loom-sdk";
import { inspect, type ComponentInspection } from "./code/inspect.ts";
import { checkImports, compile, emittedModules } from "./code/typescript.ts";
import { createManifest, createPackage } from "./output/manifest.ts";
import { readProject } from "./project/read.ts";
import { packagePath, resolveReference } from "./project/resolve.ts";
import { collectResources } from "./resources/collect.ts";
import { collectSkills } from "./resources/skills.ts";

export interface CompilerOptions {
  readonly projectDir?: string;
}

export type CheckResult =
  | {
      readonly ok: true;
      readonly manifest: CompiledLoom;
      readonly inspection: {
        readonly components: readonly ComponentInspection[];
      };
      readonly diagnostics: readonly [];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

export async function prepare(
  options: CompilerOptions,
  consume: (
    stage: string,
    scratch: string,
    manifest: CompiledLoom,
  ) => Promise<void>,
): Promise<CheckResult> {
  const root = resolve(options.projectDir ?? ".");
  const diagnostics: Diagnostic[] = [];
  let scratch: string | undefined;
  try {
    const project = await readProject(root, diagnostics);
    if (!project || diagnostics.length) return { ok: false, diagnostics };
    const entry = await resolveReference(
      root,
      project.manifest.entry,
      "entry",
      diagnostics,
    );
    const agent = project.manifest.agent
      ? await resolveReference(
          root,
          project.manifest.agent,
          "agent",
          diagnostics,
        )
      : undefined;
    const inputSchema = project.manifest.inputSchema
      ? await resolveReference(
          root,
          project.manifest.inputSchema,
          "inputSchema",
          diagnostics,
        )
      : undefined;
    if (!entry || diagnostics.length) return { ok: false, diagnostics };
    scratch = await mkdtemp(join(root, ".intloom-prepare-"));
    const stage = join(scratch, "package");
    await mkdir(stage);
    await compile(
      project,
      scratch,
      stage,
      entry,
      agent,
      inputSchema,
      diagnostics,
    );
    if (diagnostics.length) return { ok: false, diagnostics };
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
    await checkImports(project, stage, modules, diagnostics);
    if (diagnostics.length) return { ok: false, diagnostics };
    await writeFile(
      join(stage, "package.json"),
      `${JSON.stringify(createPackage(project, entry), null, 2)}\n`,
    );
    function appendInspectionDiagnostics(items: readonly Diagnostic[]) {
      diagnostics.push(
        ...items.map((diagnostic) =>
          diagnostic.file
            ? {
                ...diagnostic,
                file: sourceFiles.get(diagnostic.file) ?? diagnostic.file,
              }
            : diagnostic,
        ),
      );
    }
    const inspected = await inspect(stage, scratch, modules, {
      entry,
      agent,
      inputSchema,
    });
    appendInspectionDiagnostics(inspected.diagnostics);
    if (!inspected.entryKind || diagnostics.length)
      return { ok: false, diagnostics };
    const groups = inspected.skillGroups.map((group) => ({
      ...group,
      file: sourceFiles.get(group.file) ?? group.file,
    }));
    const skills = await collectSkills(root, groups, diagnostics);
    resources.push(
      ...(await collectResources(
        root,
        stage,
        skills.map((skill) => skill.path),
        excluded,
        diagnostics,
        copied,
      )),
    );
    if (diagnostics.length) return { ok: false, diagnostics };
    const manifest = createManifest(
      project,
      entry,
      agent,
      inputSchema,
      inspected.entryKind,
      skills,
      [...new Set(resources)].sort(),
      inspected.tools,
    );
    await writeFile(
      join(stage, "loom.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    const final = await inspect(stage, scratch, modules, "final");
    appendInspectionDiagnostics(final.diagnostics);
    if (diagnostics.length) return { ok: false, diagnostics };
    if (
      JSON.stringify(final.skillGroups) !==
      JSON.stringify(inspected.skillGroups)
    ) {
      return {
        ok: false,
        diagnostics: [
          {
            code: "UNSTABLE_DEFINITION",
            file: join(root, "loom.yaml"),
            message: "Skill references changed after final preparation",
          },
        ],
      };
    }
    if (JSON.stringify(final.tools) !== JSON.stringify(inspected.tools))
      return {
        ok: false,
        diagnostics: [
          {
            code: "UNSTABLE_DEFINITION",
            file: join(root, "loom.yaml"),
            message: "Agent tool parameters changed after final preparation",
          },
        ],
      };
    await consume(stage, scratch, manifest);
    return {
      ok: true,
      manifest,
      inspection: { components: final.components },
      diagnostics: [],
    };
  } catch (error) {
    diagnostics.push({
      code: "PROJECT_ERROR",
      message: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, diagnostics };
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}
