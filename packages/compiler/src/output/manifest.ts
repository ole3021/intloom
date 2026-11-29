import { compiledLoomSchema, type CompiledLoom } from "@intloom/loom-sdk";
import type { Inspection } from "../code/inspect.ts";
import type { Project } from "../project/read.ts";
import type { ResolvedReference } from "../project/resolve.ts";

export function createManifest(
  project: Project,
  entry: ResolvedReference,
  agent: ResolvedReference | undefined,
  inputSchema: ResolvedReference | undefined,
  kind: NonNullable<Inspection["entryKind"]>,
  skills: CompiledLoom["skills"],
  resources: string[],
  tools: CompiledLoom["tools"],
): CompiledLoom {
  const {
    entry: _entry,
    agent: _agent,
    inputSchema: _inputSchema,
    ...declaration
  } = project.manifest;
  return compiledLoomSchema.parse({
    ...declaration,
    permissions: [
      ...new Set(
        inputSchema
          ? declaration.permissions
          : ["input.read", ...declaration.permissions],
      ),
    ],
    resources,
    package: { name: project.package.name, version: project.package.version },
    entry: { module: entry.module, export: entry.export, kind },
    ...(agent
      ? {
          agent: {
            module: agent.module,
            export: agent.export,
            kind: "agent" as const,
          },
        }
      : {}),
    ...(inputSchema
      ? {
          inputSchema: {
            module: inputSchema.module,
            export: inputSchema.export,
          },
        }
      : {}),
    skills,
    ...(tools === undefined ? {} : { tools }),
  });
}

export function createPackage(project: Project, entry: ResolvedReference) {
  return {
    ...project.package,
    loom: "./loom.json",
    exports: {
      ".": {
        types: entry.module
          .replace(/\.mjs$/, ".d.mts")
          .replace(/\.js$/, ".d.ts"),
        import: entry.module,
      },
      "./loom.json": "./loom.json",
      "./*": "./*",
    },
  };
}
