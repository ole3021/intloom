import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  compiledLoomSchema,
  artifactSchema,
  supportedLoomProtocols,
  artifactIdentity,
  decodeUtf8,
  packageIdentitySchema,
  relativePathSchema,
  type CompiledExport,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { isWithin } from "../paths.ts";
import { LoomError } from "../errors.ts";

const metadataSchema = packageIdentitySchema.strip().extend({
  type: z.literal("module"),
  loom: relativePathSchema,
});

async function packageFile(directory: string, reference: string) {
  const file = await realpath(join(directory, reference));
  if (!isWithin(directory, file))
    throw new Error(`Loom file leaves its package: ${reference}`);
  return file;
}

export async function readPackageMetadata(directory: string): Promise<unknown> {
  return JSON.parse(
    decodeUtf8(await readFile(await packageFile(directory, "package.json"))),
  );
}

export async function readCompiledLoom(
  directory: string,
  packageMetadata?: unknown,
) {
  const metadata = metadataSchema.parse(
    packageMetadata ?? (await readPackageMetadata(directory)),
  );
  const raw: unknown = JSON.parse(
    decodeUtf8(await readFile(await packageFile(directory, metadata.loom))),
  );
  const parsed = compiledLoomSchema.safeParse(raw);
  if (!parsed.success) {
    const { issues } = parsed.error;
    const protocol = issues.find(({ path }) => path[0] === "loomProtocol");
    if (protocol)
      throw new LoomError("load", protocol.message, {
        details: {
          reason: "unsupported-loom-protocol",
          supported: [...supportedLoomProtocols],
        },
        info: "Install a compatible Loom or upgrade Intloom.",
      });
    if (
      issues.some(
        ({ path }) => path[0] === "artifact" && path[1] === "formatVersion",
      )
    ) {
      const version = artifactSchema.shape.formatVersion.value;
      throw new LoomError(
        "load",
        `Unsupported Loom build format. Rebuild with the matching SDK and Compiler for format ${version}.`,
        {
          details: { reason: "unsupported-build-format", supported: [version] },
        },
      );
    }
    throw parsed.error;
  }
  const manifest = parsed.data;
  if (
    join(metadata.loom) !== "loom.json" ||
    createHash("sha256").update(artifactIdentity(manifest)).digest("hex") !==
      manifest.artifact.buildId
  )
    throw new Error("Invalid Loom manifest or buildId");
  if (
    manifest.package.name !== metadata.name ||
    manifest.package.version !== metadata.version
  )
    throw new Error("Compiled Loom identity does not match package.json");
  async function resolveExport<T extends CompiledExport>(reference: T) {
    if (
      !manifest.artifact.files.some(
        (file) => file.path === join(reference.module),
      )
    )
      throw new Error("Missing module from the Loom inventory");
    const module = await packageFile(directory, reference.module);
    if (!(await stat(module)).isFile())
      throw new Error(`Expected a module file: ${reference.module}`);
    return { ...reference, module };
  }
  const entries = [];
  for (const [entryId, item] of Object.entries(manifest.entries)) {
    const { entry, inputSchema, mapInput, ...metadata } = item;
    entries.push({
      entryId,
      ...metadata,
      references: {
        entry: await resolveExport(entry),
        ...(inputSchema && { inputSchema: await resolveExport(inputSchema) }),
        ...(mapInput && {
          mapInput: await resolveExport(mapInput),
        }),
      },
    });
  }
  const migrations: Record<string, CompiledExport> = {};
  for (const [version, reference] of Object.entries(manifest.migrations ?? {}))
    migrations[version] = await resolveExport(reference);
  if (manifest.agent) await resolveExport(manifest.agent);
  for (const resource of [
    ...manifest.resources,
    ...manifest.skills.map((skill) => skill.path),
  ])
    await packageFile(directory, resource);
  const skills = Object.fromEntries(
    await Promise.all(
      manifest.skills.map(
        async (skill) =>
          [
            join(skill.path),
            await packageFile(directory, join(skill.path, "SKILL.md")),
          ] as const,
      ),
    ),
  );
  return {
    manifest,
    migrations,
    entries,
    requiredPurposes: [
      ...new Set(
        entries.flatMap(({ definition }) => definition.requiredPurposes),
      ),
    ],
    skills,
  };
}

export type BoundLoom = Awaited<ReturnType<typeof readCompiledLoom>>;
export type BoundEntry = BoundLoom["entries"][number];

export function selectEntry(
  bound: BoundLoom,
  entryId = bound.manifest.defaultEntry,
) {
  const { entries } = bound;
  const selected =
    entryId === undefined && entries.length === 1
      ? entries[0]
      : entries.find((item) => item.entryId === entryId);
  if (selected) return selected;
  const available = entries.map((item) => item.entryId);
  throw new LoomError(
    "validation",
    entryId === undefined
      ? "Select a Loom entry"
      : `Unknown Loom entry: ${entryId}`,
    {
      details: {
        reason: entryId === undefined ? "entry-required" : "unknown-entry",
        entries: available,
      },
      info: `Select one of: ${available.join(", ")}`,
    },
  );
}
