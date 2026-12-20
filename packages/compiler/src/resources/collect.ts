import type { CompilerIssue } from "../contracts.ts";
import { cp, lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import { excludedFromArchive } from "./archive.ts";
import {
  isPrivateProjectPath,
  isWithin,
  packagePath,
} from "../project/resolve.ts";

export async function collectResources(
  root: string,
  stage: string,
  paths: readonly string[],
  excluded: readonly string[],
  diagnostics: CompilerIssue[],
  copied = new Set<string>(),
): Promise<string[]> {
  const collected: string[] = [];
  const missing = new Set(
    paths.map((path) => packagePath(relative(root, resolve(root, path)))),
  );
  const unique = [...missing].sort();
  const before = diagnostics.length;
  const copy = async (source: string): Promise<void> => {
    const real = await realpath(source);
    const local = packagePath(relative(root, source));
    missing.delete(local);
    if (
      real !== source ||
      !isWithin(root, source) ||
      excluded.some((path) => isWithin(path, source)) ||
      local.split("/").includes("node_modules") ||
      isPrivateProjectPath(local)
    ) {
      diagnostics.push({
        code: "INVALID_RESOURCE",
        file: source,
        message:
          "Resources must be regular files or directories inside the Loom, outside private paths, dependencies and build directories.",
        suggestion:
          "Use the exact path to public files without symbolic links.",
      });
      return;
    }
    if (excludedFromArchive(local)) {
      diagnostics.push({
        code: "INVALID_RESOURCE",
        file: source,
        message:
          "Remove npm ignore files and resources excluded from package archives",
      });
      return;
    }
    const info = await lstat(real);
    if (info.isDirectory()) {
      const names = await readdir(real);
      if (!names.length) {
        diagnostics.push({
          code: "INVALID_RESOURCE",
          file: source,
          message: "An npm archive cannot deliver an empty directory",
        });
        return;
      }
      for (const name of names.sort()) await copy(join(source, name));
    } else if (!info.isFile()) {
      diagnostics.push({
        code: "INVALID_RESOURCE",
        file: source,
        message: "Expected a regular file or directory",
      });
    } else if (!copied.has(local)) {
      if (local === "package.json" || local === "loom.json") {
        diagnostics.push({
          code: "RESOURCE_COLLISION",
          file: source,
          message: "This path is reserved for generated package metadata",
        });
        return;
      }
      const destination = join(stage, local);
      try {
        await lstat(destination);
        diagnostics.push({
          code: "RESOURCE_COLLISION",
          file: source,
          message: "This resource would overwrite compiled code",
        });
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await mkdir(dirname(destination), { recursive: true });
      await cp(source, destination, { preserveTimestamps: true });
      copied.add(local);
    }
  };
  for (const local of unique.filter(
    (path, _, all) =>
      !all.some((parent) => parent !== path && path.startsWith(`${parent}/`)),
  )) {
    try {
      await copy(resolve(root, local));
      collected.push(`./${local}`);
    } catch (error) {
      diagnostics.push({
        code: "MISSING_RESOURCE",
        file: resolve(root, local),
        message: error instanceof Error ? error.message : String(error),
        suggestion: "Check the resource path and filename in loom.yaml.",
      });
    }
  }
  if (diagnostics.length === before)
    for (const local of missing)
      diagnostics.push({
        code: "MISSING_RESOURCE",
        file: local,
        message: `The declared resource '${local}' is missing from the selected directory.`,
        suggestion: "Check the resource path and exact filename in loom.yaml.",
      });
  return collected;
}
