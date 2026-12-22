import { createHash } from "node:crypto";
import {
  artifactIdentity,
  type CompiledEntry,
  type CompiledLoom,
  type LoomArtifact,
  compiledLoomSchema,
  type LoomPermission,
  singleEntryId,
} from "@intloom/loom-sdk/framework";
import type { SourceAnalysis } from "../analyze-source.ts";
import type { SourcePackage } from "../project/source.ts";

export function createManifest(
  project: SourcePackage,
  inspected: SourceAnalysis,
  skills: CompiledLoom["skills"],
  resources: string[],
  files: LoomArtifact["files"],
): CompiledLoom {
  const { agent } = project;
  const {
    entry: _entry,
    entries: named,
    output: _output,
    agent: _agent,
    fromEntryInput: _fromEntryInput,
    migrations: _migrations,
    ...declaration
  } = project.manifest;
  const entries: Record<string, CompiledEntry> = Object.create(null);
  for (const [id, source] of Object.entries(project.entries)) {
    const {
      entry: { module, export: name },
      output,
      name: label,
      description,
    } = source;
    const info = inspected.entries[id];
    if (!info) throw new Error(`Missing inspection for '${id}'`);
    const { inputSchema, fromEntryInput, entryKind, tools, definition } = info;
    entries[id] = {
      ...(label && { name: label }),
      ...(description !== undefined && { description }),
      entry: { module, export: name, kind: entryKind },
      output,
      ...(inputSchema && { inputSchema }),
      ...(fromEntryInput && { fromEntryInput }),
      ...(tools && { tools }),
      definition,
    };
  }
  const shared = {
    ...declaration,
    ...(inspected.fileOperations.length && {
      fileOperations: inspected.fileOperations,
    }),
    permissions: [
      ...new Set<LoomPermission>(
        Object.values(entries).every((item) => item.inputSchema)
          ? declaration.permissions
          : ["input.read", ...declaration.permissions],
      ),
    ],
    resources,
    package: { name: project.package.name, version: project.package.version },
    ...(agent
      ? {
          agent: {
            module: agent.module,
            export: agent.export,
            kind: "agent" as const,
          },
        }
      : {}),
    ...(Object.keys(project.migrations).length && {
      migrations: Object.fromEntries(
        Object.entries(project.migrations).map(
          ([version, { module, export: name }]) => [
            version,
            { module, export: name },
          ],
        ),
      ),
    }),
    skills,
  };
  const manifest = named
    ? {
        ...shared,
        schemaVersion: "0.7" as const,
        entries,
        artifact: { formatVersion: 3 as const, files },
      }
    : single();
  function single() {
    const selected = entries[singleEntryId];
    if (!selected) throw new Error("Missing single entry");
    const {
      definition,
      name: _name,
      description: _description,
      ...fields
    } = selected;
    return {
      ...shared,
      ...fields,
      artifact: {
        formatVersion:
          declaration.schemaVersion === "0.7" ? (2 as const) : (1 as const),
        definition,
        files,
      },
    };
  }
  const buildId = createHash("sha256")
    .update(artifactIdentity(manifest))
    .digest("hex");
  return compiledLoomSchema.parse({
    ...manifest,
    artifact: { ...manifest.artifact, buildId },
  });
}

export function createPackage(project: SourcePackage) {
  const module = project.manifest.entries
    ? "./intloom-entries.js"
    : project.entries[singleEntryId]?.entry.module;
  if (!module) throw new Error("Missing entry module");
  return {
    ...project.package,
    loom: "./loom.json",
    exports: {
      ".": {
        types: module.replace(/\.mjs$/, ".d.mts").replace(/\.js$/, ".d.ts"),
        import: module,
      },
      "./loom.json": "./loom.json",
    },
  };
}
