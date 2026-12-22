import type { CompilerIssue } from "../contracts.ts";
import { spawn } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type CompiledExport,
  type CompiledEntry,
  type LoomSchema,
  describeDefinition,
  displayIssues,
  compiledLoomSchema,
  type DefinitionKind,
  packageIdentitySchema,
  migrationSchema,
  readDefinition,
  readEntryTransform,
  readSchema,
  walkWorkflow,
} from "@intloom/loom-sdk/framework";

export type InputSchemaOwner = "module" | "entry" | "exec";

export interface EntryInspection {
  readonly definition: CompiledEntry["definition"];
  readonly fromEntryInput?: CompiledExport;
  readonly entryKind: DefinitionKind;
  readonly inputSchema?: NonNullable<CompiledEntry["inputSchema"]>;
  readonly inputSchemaOwner?: InputSchemaOwner;
  readonly tools?: NonNullable<CompiledEntry["tools"]>;
}

export interface Inspection {
  readonly entries: Record<string, EntryInspection>;
  readonly skillGroups: readonly {
    readonly file: string;
    readonly paths: readonly string[];
  }[];
  readonly diagnostics: readonly CompilerIssue[];
}

export type InspectionRequest =
  | {
      readonly named: boolean;
      readonly entries: Readonly<
        Record<
          string,
          { entry: CompiledExport; fromEntryInput?: CompiledExport | undefined }
        >
      >;
      readonly agent: CompiledExport | undefined;
      readonly migrations: Readonly<Record<string, CompiledExport>>;
    }
  | "final";

export async function inspectModules(
  stage: string,
  modules: readonly string[],
  request: InspectionRequest,
): Promise<Inspection> {
  const diagnostics: CompilerIssue[] = [];
  const entries: Record<string, EntryInspection> = Object.create(null);
  const skillGroups: { file: string; paths: readonly string[] }[] = [];
  const seen = new Set<unknown>();
  const exports = new Map<string, Record<string, unknown>>();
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
  const expected = compiled?.entries;
  const references =
    compiled && expected ? { ...compiled, named: true } : request;
  if (references === "final") throw new Error("Missing compiled manifest");

  for (const file of modules) {
    try {
      exports.set(file, await import(pathToFileURL(file).href));
    } catch (error) {
      diagnostics.push({
        code: "DEFINITION_LOAD",
        file,
        message: error instanceof Error ? error.message : String(error),
        suggestion:
          "Check the module imports and move business logic out of module initialization.",
      });
    }
  }
  if (diagnostics.length) return { entries, skillGroups, diagnostics };
  for (const [version, reference] of Object.entries(
    references.migrations ?? {},
  )) {
    const file = join(stage, reference.module);
    const selected = exports.get(file)?.[reference.export];
    if (!migrationSchema.safeParse(selected).success)
      diagnostics.push({
        code: "INVALID_MIGRATION",
        file: "loom.yaml",
        path: ["migrations", version],
        message: `Expected '${reference.export}' in ${reference.module} to export a migration definition`,
      });
  }

  function inspectDefinition(
    file: string,
    name: string,
    expectedKind?: DefinitionKind,
  ) {
    const result = readDefinition(exports.get(file) ?? {}, name, expectedKind);
    if (!result.ok) {
      diagnostics.push(
        ...result.issues.map((item) => ({
          ...item,
          file,
          ...(item.path?.includes("tools") && {
            suggestion:
              "Give each Code tool a unique name, a description and JSON-compatible inputs and outputs.",
          }),
        })),
      );
      return;
    }
    const components =
      result.kind === "workflow"
        ? Array.from(walkWorkflow(result.value.steps), ({ node }) =>
            "exec" in node ? node.exec : undefined,
          )
        : [result.value];
    for (const component of components) {
      if (component?.kind !== "agent" || seen.has(component)) continue;
      seen.add(component);
      skillGroups.push({ file, paths: component.skills ?? [] });
    }
    return result;
  }

  if (references.agent) {
    const file = join(stage, references.agent.module);
    const answer = inspectDefinition(file, references.agent.export, "agent");
    if (answer?.kind === "agent") {
      for (const name of ["startRun", "startPatch"])
        if (answer.value.tools?.some((tool) => tool.name === name))
          diagnostics.push({
            code: "PLATFORM_TOOL_CONFLICT",
            file,
            path: [references.agent.export, "tools", name],
            message: `Main Agent tool name '${name}' is reserved for the platform`,
          });
    }
  }
  for (const [id, { entry, fromEntryInput }] of Object.entries(
    references.entries,
  )) {
    const start = diagnostics.length;
    const inspected = inspectEntry(
      entry,
      fromEntryInput,
      expected?.[id]?.entry.kind,
    );
    if (inspected) entries[id] = inspected;
    if (references.named)
      for (const item of diagnostics.splice(start))
        diagnostics.push({
          ...item,
          path: ["entries", id, ...(item.path ?? [])],
        });
  }
  return { entries, skillGroups, diagnostics };

  function inspectEntry(
    entry: CompiledExport,
    adapter: CompiledExport | undefined,
    kind: DefinitionKind | undefined,
  ): EntryInspection | undefined {
    const entryFile = join(stage, entry.module);
    const loaded = inspectDefinition(entryFile, entry.export, kind);
    if (!loaded) return;
    const entryNamespace = exports.get(entryFile) ?? {};
    const target = { module: entry.module, export: entry.export };
    let inputSchema: EntryInspection["inputSchema"];
    let inputSchemaOwner: InputSchemaOwner | undefined;
    let schema: LoomSchema | undefined;
    if (loaded.entry?.inputSchema) {
      schema = loaded.entry.inputSchema;
      inputSchema = target;
      // The SDK reader lifts a wrapped Workflow's schema onto the normalized entry.
      inputSchemaOwner = loaded.kind === "workflow" ? "exec" : "entry";
    } else if (loaded.kind === "workflow") {
      schema = loaded.value.inputSchema;
      inputSchema = { ...target, property: "inputSchema" };
      inputSchemaOwner = "entry";
    }
    const workflowSchemaAlias =
      loaded.kind === "workflow" &&
      !loaded.entry &&
      schema &&
      entryNamespace.inputSchema === schema;
    if (
      Object.hasOwn(entryNamespace, "inputSchema") &&
      entry.export !== "inputSchema" &&
      !workflowSchemaAlias
    ) {
      if (loaded.entry || loaded.kind === "workflow")
        diagnostics.push({
          code: "CONFLICTING_ENTRY",
          file: entryFile,
          path: ["inputSchema"],
          message: "Declare the public input schema once on the entry",
        });
      else {
        inputSchema = { module: entry.module, export: "inputSchema" };
        inputSchemaOwner = "module";
        const result = readSchema(entryNamespace, inputSchema.export);
        if (result.ok) schema = result.value;
        else
          diagnostics.push(
            ...result.issues.map((item) => ({ ...item, file: entryFile })),
          );
      }
    }
    let fromEntryInput: CompiledExport | undefined;
    if (loaded.kind === "workflow" && adapter) {
      diagnostics.push({
        code: "CONFLICTING_ENTRY",
        file: "loom.yaml",
        path: ["fromEntryInput"],
        message: "A Workflow owns its input. Adapt it inside the Workflow.",
      });
    } else if (loaded.entry) {
      if (!compiled && adapter)
        diagnostics.push({
          code: "CONFLICTING_ENTRY",
          file: "loom.yaml",
          path: ["fromEntryInput"],
          message: "Declare the adapter on the entry",
        });
      if (loaded.entry.fromEntryInput) fromEntryInput = target;
    } else if (adapter) {
      const { module, export: name } = adapter;
      const file = join(stage, module);
      const result = readEntryTransform(exports.get(file) ?? {}, name);
      if (result.ok) fromEntryInput = { module, export: name };
      else
        diagnostics.push(...result.issues.map((item) => ({ ...item, file })));
    }
    const description = describeDefinition(loaded, schema, (path) =>
      diagnostics.push({
        code: "INVALID_TOOL_INPUT",
        file: entryFile,
        path: [entry.export, ...path],
        message: "Tool input must project to a JSON Schema object",
      }),
    );
    const input = description.definition.input;
    if (input.display)
      for (const issue of displayIssues(input.display, input.schema))
        diagnostics.push({
          ...issue,
          file: entryFile,
          path: [entry.export, ...issue.path],
          suggestion:
            "Match inputDescription to the public schema before parsing or transformation.",
        });
    return {
      entryKind: loaded.kind,
      ...(inputSchema && inputSchemaOwner && { inputSchema, inputSchemaOwner }),
      ...(fromEntryInput && { fromEntryInput }),
      ...description,
    };
  }
}

export async function inspect(
  stage: string,
  scratch: string,
  modules: readonly string[],
  request: InspectionRequest,
): Promise<Inspection> {
  const phase = request === "final" ? "final" : "initial";
  const resultFile = join(scratch, `${phase}.json`);
  const runner = join(scratch, `${phase}.mjs`);
  await writeFile(
    runner,
    [
      `import { inspectModules } from ${JSON.stringify(import.meta.url)};`,
      'import { writeFile } from "node:fs/promises";',
      `const result = await inspectModules(${JSON.stringify(stage)}, ${JSON.stringify(modules)}, ${JSON.stringify(request)});`,
      `await writeFile(${JSON.stringify(resultFile)}, JSON.stringify(result));`,
    ].join("\n"),
  );
  const child = spawn(process.execPath, [runner], {
    cwd: stage,
    stdio: ["ignore", "ignore", "pipe"],
  });
  const limit = 8192;
  let tail = Buffer.alloc(0);
  let truncated = false;
  child.stderr.on("data", (chunk: Buffer) => {
    if (tail.length + chunk.length > limit) truncated = true;
    tail = Buffer.concat([tail, chunk]).subarray(-limit);
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, 30000);
  let errorMessage: string | undefined;
  child.on("error", (error) => {
    errorMessage = error.message;
  });
  await new Promise<void>((done) => child.once("close", () => done()));
  clearTimeout(timer);
  function failure(reason: string): Inspection {
    const stderr = tail.toString().trim();
    return {
      entries: {},
      skillGroups: [],
      diagnostics: [
        {
          code: timedOut ? "DEFINITION_TIMEOUT" : "DEFINITION_LOAD",
          file: "loom.yaml",
          message: `${phase} definition inspection: ${reason}${truncated ? " [stderr truncated to last 8 KiB]" : ""}${stderr ? `\n${stderr}` : ""}`,
          suggestion:
            "Keep module initialization synchronous where possible. Move I/O, timers and process control into execution functions.",
        },
      ],
    };
  }
  if (timedOut) return failure("exceeded the 30 second limit.");
  if (errorMessage) return failure(errorMessage);
  if (child.signalCode) return failure(`terminated by ${child.signalCode}.`);
  if (child.exitCode !== 0)
    return failure(`exited with code ${child.exitCode}.`);
  try {
    const result: Inspection = JSON.parse(await readFile(resultFile, "utf8"));
    if (
      Array.isArray(result?.diagnostics) &&
      Array.isArray(result.skillGroups) &&
      (result.diagnostics.length ||
        (result.entries &&
          Object.keys(result.entries).length &&
          Object.values(result.entries).every(
            (item) => item.entryKind && item.definition,
          )))
    )
      return result;
  } catch {
    return failure("exited with code 0 without a readable inspection result.");
  }
  return failure("invalid inspection result.");
}
