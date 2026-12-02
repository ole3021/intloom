import type { CompilerIssue } from "../contracts.ts";
import { access, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type CompiledExport,
  type CompiledLoom,
  type CompiledTool,
  compiledLoomSchema,
  type DefinitionKind,
  getDefinitionKind,
  packageIdentitySchema,
  readDefinition,
  readEntryTransform,
  readSchema,
} from "@intloom/loom-sdk/framework";
import { agentTools } from "./agent.ts";
import { visitSteps } from "./workflow.ts";
import { runProcess } from "../typescript.ts";

export interface LoomComponent {
  readonly kind: DefinitionKind;
  readonly module: string;
  readonly path: readonly string[];
}

export interface Inspection {
  readonly components: readonly LoomComponent[];
  readonly entryKind?: DefinitionKind;
  readonly inputSchema?: NonNullable<CompiledLoom["inputSchema"]>;
  readonly tools?: NonNullable<CompiledLoom["tools"]>;
  readonly skillGroups: readonly {
    readonly file: string;
    readonly paths: readonly string[];
  }[];
  readonly diagnostics: readonly CompilerIssue[];
}

export type InspectionRequest =
  | {
      readonly entry: CompiledExport;
      readonly agent: CompiledExport | undefined;
      readonly fromEntryInput: CompiledExport | undefined;
    }
  | "final";

export async function inspectModules(
  stage: string,
  modules: readonly string[],
  request: InspectionRequest,
): Promise<Inspection> {
  const diagnostics: CompilerIssue[] = [];
  const skillGroups: { file: string; paths: readonly string[] }[] = [];
  const components: LoomComponent[] = [];
  const seen = new Set<unknown>();
  const exports = new Map<string, Record<string, unknown>>();
  let entryTools: CompiledTool[] | undefined;
  let inputSchema: Inspection["inputSchema"];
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
  const { entry } = references;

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
        ...result.issues.map(({ path: issue, ...diagnostic }) => ({
          ...diagnostic,
          file,
          path: [...path, ...(issue?.slice(1) ?? [])],
        })),
      );
      return;
    }
    const { kind, value } = result;
    if (site === true && kind === "workflow" && value.inputSchema)
      inputSchema = {
        module: entry.module,
        export: name,
        property: "inputSchema",
      };
    if (kind === "agent" && "fromEntryInput" in value)
      diagnostics.push({
        code: "INVALID_DEFINITION",
        file,
        path: [...path, "fromEntryInput"],
        message:
          "Export the transform and reference it with fromEntryInput in loom.yaml",
      });
    if (kind === "agent" && site !== undefined && value.tools?.length) {
      const tools = agentTools(value.tools, file, path, diagnostics);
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
      visitSteps(value, (exec, name) =>
        visit(
          { [name]: exec },
          file,
          [...path, "steps", name],
          undefined,
          site === true ? name : undefined,
        ),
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
      diagnostics.push(...answer.issues.map((item) => ({ ...item, file })));
  }
  const entryNamespace = exports.get(entryFile) ?? {};
  if (
    entryKind !== "workflow" &&
    Object.hasOwn(entryNamespace, "inputSchema")
  ) {
    inputSchema = { module: references.entry.module, export: "inputSchema" };
    const result = readSchema(entryNamespace, inputSchema.export);
    if (!result.ok)
      diagnostics.push(
        ...result.issues.map((item) => ({ ...item, file: entryFile })),
      );
  }
  if (references.fromEntryInput) {
    const file = join(stage, references.fromEntryInput.module);
    const result = readEntryTransform(
      exports.get(file) ?? {},
      references.fromEntryInput.export,
    );
    if (!result.ok)
      diagnostics.push(...result.issues.map((item) => ({ ...item, file })));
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
    ...(inputSchema && { inputSchema }),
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
