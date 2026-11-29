import { access, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type CompiledExport,
  type CompiledLoom,
  type CompiledTool,
  compiledLoomSchema,
  compiledToolSchema,
  type DefinitionKind,
  type Diagnostic,
  getDefinitionKind,
  packageIdentitySchema,
  readDefinition,
  readSchema,
} from "@intloom/loom-sdk";
import { z } from "zod";
import { runProcess } from "./typescript.ts";

export interface ComponentInspection {
  readonly kind: DefinitionKind;
  readonly module: string;
  readonly path: readonly string[];
}

export interface Inspection {
  readonly components: readonly ComponentInspection[];
  readonly entryKind?: DefinitionKind;
  readonly tools?: NonNullable<CompiledLoom["tools"]>;
  readonly skillGroups: readonly {
    readonly file: string;
    readonly paths: readonly string[];
  }[];
  readonly diagnostics: readonly Diagnostic[];
}

export type InspectionRequest =
  | {
      readonly entry: CompiledExport;
      readonly agent: CompiledExport | undefined;
      readonly inputSchema: CompiledExport | undefined;
    }
  | "final";

export async function inspectModules(
  stage: string,
  modules: readonly string[],
  request: InspectionRequest,
): Promise<Inspection> {
  const diagnostics: Diagnostic[] = [];
  const skillGroups: { file: string; paths: readonly string[] }[] = [];
  const components: ComponentInspection[] = [];
  const seen = new Set<unknown>();
  const exports = new Map<string, Record<string, unknown>>();
  let entryTools: CompiledTool[] | undefined;
  const stepTools = new Map<string, CompiledTool[]>();

  const compiled =
    request === "final"
      ? compiledLoomSchema.parse(
          JSON.parse(await readFile(join(stage, "loom.json"), "utf8")),
        )
      : undefined;
  if (compiled) {
    const metadata = JSON.parse(
      await readFile(join(stage, "package.json"), "utf8"),
    );
    const identity = packageIdentitySchema.strip().parse(metadata);
    if (
      metadata.loom !== "./loom.json" ||
      metadata.type !== "module" ||
      identity.name !== compiled.package.name ||
      identity.version !== compiled.package.version
    )
      throw new Error("Compiled manifest and package metadata do not match");
    for (const resource of [
      ...compiled.resources,
      ...compiled.skills.map((skill) => join(skill.path, "SKILL.md")),
    ])
      await access(join(stage, resource));
  }
  const references = compiled ?? request;
  if (references === "final") throw new Error("Missing compiled manifest");

  for (const file of modules) {
    try {
      exports.set(file, await import(pathToFileURL(file).href));
    } catch (error) {
      diagnostics.push({
        code: "DEFINITION_LOAD",
        file,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  function visit(
    namespace: Readonly<Record<string, unknown>>,
    file: string,
    path: readonly string[],
    expectedKind?: DefinitionKind,
    site?: true | string,
  ) {
    const name = path.at(-1) ?? "default";
    const result = readDefinition(namespace, name, expectedKind);
    if (!result.ok) {
      diagnostics.push(
        ...result.diagnostics.map(({ path: issue, ...diagnostic }) => ({
          ...diagnostic,
          file,
          path: [...path, ...(issue?.slice(1) ?? [])],
        })),
      );
      return;
    }
    const { kind, value } = result;
    if (kind === "agent" && site !== undefined && value.tools?.length) {
      const tools: CompiledTool[] = [];
      for (const tool of value.tools) {
        try {
          const parameters = tool.inputSchema
            ? z.toJSONSchema(tool.inputSchema, {
                io: "input",
                target: "draft-7",
              })
            : { type: "object", properties: {}, additionalProperties: false };
          tools.push(compiledToolSchema.parse({ name: tool.name, parameters }));
        } catch {
          diagnostics.push({
            code: "INVALID_TOOL_INPUT",
            file,
            path: [...path, "tools", tool.name, "inputSchema"],
            message: "Tool input must project to a JSON Schema object",
          });
        }
      }
      if (site === true) entryTools = tools;
      else stepTools.set(site, tools);
    }
    components.push({
      kind,
      module: relative(stage, file).replaceAll("\\", "/"),
      path,
    });
    if (seen.has(value)) return kind;
    seen.add(value);
    if (kind === "agent") {
      skillGroups.push({ file, paths: value.skills ?? [] });
      for (const tool of value.tools ?? [])
        visit(
          { [tool.name]: tool },
          file,
          [...path, "tools", tool.name],
          "code",
        );
    } else if (kind === "workflow") {
      for (const step of value.steps)
        visit(
          { [step.name]: step.exec },
          file,
          [...path, "steps", step.name],
          undefined,
          site === true ? step.name : undefined,
        );
    }
    return kind;
  }

  const entryFile = join(stage, references.entry.module);
  const entryKind = visit(
    exports.get(entryFile) ?? {},
    entryFile,
    [references.entry.export],
    compiled?.entry.kind,
    true,
  );
  if (references.agent) {
    const file = join(stage, references.agent.module);
    const target = exports.get(file) ?? {};
    const answer = readDefinition(target, references.agent.export, "agent");
    if (answer.ok && answer.kind === "agent") {
      for (const name of ["startRun", "startPatch"])
        if (answer.value.tools?.some((tool) => tool.name === name)) {
          diagnostics.push({
            code: "PLATFORM_TOOL_CONFLICT",
            file,
            path: [references.agent.export, "tools", name],
            message: `Main Agent tool name '${name}' is reserved for the platform`,
          });
        }
    }
    if (
      file !== entryFile ||
      references.agent.export !== references.entry.export
    )
      visit(target, file, [references.agent.export], "agent");
    else if (!answer.ok)
      diagnostics.push(
        ...answer.diagnostics.map((item) => ({ ...item, file })),
      );
  }
  if (references.inputSchema) {
    const file = join(stage, references.inputSchema.module);
    const result = readSchema(
      exports.get(file) ?? {},
      references.inputSchema.export,
    );
    if (!result.ok)
      diagnostics.push(
        ...result.diagnostics.map((item) => ({ ...item, file })),
      );
  }
  for (const [file, namespace] of exports) {
    for (const [name, value] of Object.entries(namespace)) {
      if (
        (file === entryFile && name === references.entry.export) ||
        (references.agent &&
          file === join(stage, references.agent.module) &&
          name === references.agent.export)
      )
        continue;
      if (getDefinitionKind(value)) visit(namespace, file, [name]);
    }
  }

  return {
    ...(entryKind ? { entryKind } : {}),
    ...(entryTools === undefined && !stepTools.size
      ? {}
      : {
          tools: {
            ...(entryTools === undefined ? {} : { entry: entryTools }),
            ...(stepTools.size ? { steps: Object.fromEntries(stepTools) } : {}),
          },
        }),
    components,
    skillGroups,
    diagnostics,
  };
}

export async function inspect(
  stage: string,
  scratch: string,
  modules: readonly string[],
  request: InspectionRequest,
): Promise<Inspection> {
  const resultFile = join(scratch, "inspection.json");
  const runner = join(scratch, "inspect.mjs");
  await writeFile(
    runner,
    [
      `import { inspectModules } from ${JSON.stringify(import.meta.url)};`,
      'import { writeFile } from "node:fs/promises";',
      `const result = await inspectModules(${JSON.stringify(stage)}, ${JSON.stringify(modules)}, ${JSON.stringify(request)});`,
      `await writeFile(${JSON.stringify(resultFile)}, JSON.stringify(result));`,
    ].join("\n"),
  );
  const result = await runProcess(process.execPath, [runner], stage);
  if (result.code !== 0)
    return {
      components: [],
      skillGroups: [],
      diagnostics: [
        {
          code: "DEFINITION_LOAD",
          message:
            result.output.trim() ||
            `Definition inspection exited with code ${result.code}`,
        },
      ],
    };
  try {
    return JSON.parse(await readFile(resultFile, "utf8")) as Inspection;
  } catch (error) {
    return {
      components: [],
      skillGroups: [],
      diagnostics: [
        {
          code: "DEFINITION_LOAD",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}
