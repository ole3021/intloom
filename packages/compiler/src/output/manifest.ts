import { createHash } from "node:crypto";
import {
  artifactIdentity,
  artifactSchema,
  type CompiledEntry,
  type CompiledLoom,
  type LoomArtifact,
  compiledLoomSchema,
  type LoomPermission,
  singleEntryId,
} from "@intloom/loom-sdk/framework";
import type { SourceAnalysis } from "../analyze-source.ts";
import type { SourcePackage } from "../source/package.ts";

export function createManifest(
  sourcePackage: SourcePackage,
  inspected: SourceAnalysis,
  skills: CompiledLoom["skills"],
  resources: string[],
  files: LoomArtifact["files"],
): CompiledLoom {
  const { agent } = sourcePackage;
  const {
    entry: _entry,
    entries: _entries,
    output: _output,
    agent: _agent,
    mapInput: _mapInput,
    migrations: _migrations,
    ...declaration
  } = sourcePackage.declaration;
  const entries: Record<string, CompiledEntry> = Object.create(null);
  for (const [id, source] of Object.entries(sourcePackage.entries)) {
    const {
      entry: { module, export: name },
      output,
      name: label,
      description,
    } = source;
    const info = inspected.entries[id];
    if (!info) throw new Error(`Missing inspection for '${id}'`);
    const { inputSchema, mapInput, entryKind, tools, definition } = info;
    entries[id] = {
      ...(label && { name: label }),
      ...(description !== undefined && { description }),
      entry: { module, export: name, kind: entryKind },
      output,
      ...(inputSchema && { inputSchema }),
      ...(mapInput && { mapInput }),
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
        Object.values(entries).every(
          (item) => item.definition.input.kind === "custom",
        )
          ? declaration.permissions
          : ["input.read", ...declaration.permissions],
      ),
    ],
    resources,
    package: {
      name: sourcePackage.package.name,
      version: sourcePackage.package.version,
    },
    ...(agent
      ? {
          agent: {
            module: agent.module,
            export: agent.export,
            kind: "agent" as const,
          },
        }
      : {}),
    ...(Object.keys(sourcePackage.migrations).length && {
      migrations: Object.fromEntries(
        Object.entries(sourcePackage.migrations).map(
          ([version, { module, export: name }]) => [
            version,
            { module, export: name },
          ],
        ),
      ),
    }),
    skills,
  };
  const manifest = {
    ...shared,
    entries,
    artifact: {
      formatVersion: artifactSchema.shape.formatVersion.value,
      files,
    },
  };
  const buildId = createHash("sha256")
    .update(artifactIdentity(manifest))
    .digest("hex");
  return compiledLoomSchema.parse({
    ...manifest,
    artifact: { ...manifest.artifact, buildId },
  });
}

export function createPackage(sourcePackage: SourcePackage) {
  const module = sourcePackage.declaration.entries
    ? "./intloom-entries.js"
    : sourcePackage.entries[singleEntryId]?.entry.module;
  if (!module) throw new Error("Missing entry module");
  return {
    ...sourcePackage.package,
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
