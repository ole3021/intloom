import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  compiledLoomSchema,
  artifactIdentity,
  decodeUtf8,
  packageIdentitySchema,
  relativePathSchema,
  type CompiledExport,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { isWithin } from "../paths.ts";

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
  const manifest = compiledLoomSchema.parse(
    JSON.parse(
      decodeUtf8(await readFile(await packageFile(directory, metadata.loom))),
    ),
  );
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
  const entry = await resolveExport(manifest.entry);
  const migrations: Record<string, CompiledExport> = {};
  for (const [version, reference] of Object.entries(manifest.migrations ?? {}))
    migrations[version] = await resolveExport(reference);
  if (manifest.agent) await resolveExport(manifest.agent);
  const inputSchema =
    manifest.inputSchema && (await resolveExport(manifest.inputSchema));
  const fromEntryInput =
    manifest.fromEntryInput && (await resolveExport(manifest.fromEntryInput));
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
    references: {
      entry,
      ...(inputSchema && { inputSchema }),
      ...(fromEntryInput && { fromEntryInput }),
    },
    skills,
  };
}

export type BoundLoom = Awaited<ReturnType<typeof readCompiledLoom>>;
