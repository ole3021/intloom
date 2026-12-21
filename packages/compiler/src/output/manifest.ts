import { createHash } from "node:crypto";
import {
  artifactIdentity,
  type CompiledLoom,
  type LoomArtifact,
  compiledLoomSchema,
  type LoomPermission,
} from "@intloom/loom-sdk/framework";
import type { SourceAnalysis } from "../analyze-source.ts";
import type { Project } from "../project/read.ts";
import type { SourcePackage } from "../project/source.ts";
import type { ResolvedReference } from "../project/resolve.ts";

export function createManifest(
  project: SourcePackage,
  inspected: SourceAnalysis,
  skills: CompiledLoom["skills"],
  resources: string[],
  files: LoomArtifact["files"],
): CompiledLoom {
  const { entry, agent } = project;
  const { inputSchema, fromEntryInput, entryKind, tools, definition } =
    inspected;
  const {
    entry: _entry,
    agent: _agent,
    fromEntryInput: _fromEntryInput,
    migrations: _migrations,
    ...declaration
  } = project.manifest;
  const manifest: Omit<CompiledLoom, "artifact"> = {
    ...declaration,
    ...(inspected.fileOperations.length && {
      fileOperations: inspected.fileOperations,
    }),
    permissions: [
      ...new Set<LoomPermission>(
        inputSchema
          ? declaration.permissions
          : ["input.read", ...declaration.permissions],
      ),
    ],
    resources,
    package: { name: project.package.name, version: project.package.version },
    entry: { module: entry.module, export: entry.export, kind: entryKind },
    ...(agent
      ? {
          agent: {
            module: agent.module,
            export: agent.export,
            kind: "agent" as const,
          },
        }
      : {}),
    ...(inputSchema && { inputSchema }),
    ...(fromEntryInput && { fromEntryInput }),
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
    ...(tools && { tools }),
  };
  const artifact = {
    formatVersion:
      declaration.schemaVersion === "0.7" ? (2 as const) : (1 as const),
    definition,
    files,
  };
  const buildId = createHash("sha256")
    .update(artifactIdentity({ ...manifest, artifact }))
    .digest("hex");
  return compiledLoomSchema.parse({
    ...manifest,
    artifact: { ...artifact, buildId },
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
    },
  };
}
