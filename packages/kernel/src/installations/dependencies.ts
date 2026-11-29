import { readFile, realpath } from "node:fs/promises";
import { findPackageJSON } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { loomIdSchema } from "@intloom/loom-sdk";
import { z } from "zod";

const dependencies = z.record(loomIdSchema, z.string()).optional();
const packageDependencies = z.object({
  dependencies,
  optionalDependencies: dependencies,
  peerDependencies: dependencies,
});

export function installedPackageManifest(name: string, base: string) {
  try {
    return findPackageJSON(name, pathToFileURL(base));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ERR_MODULE_NOT_FOUND")
      throw error;
  }
}

// Node still resolves imports. Only declared package directories become readable.
export async function dependencyReadRoots(
  directory: string,
  direct?: readonly string[],
): Promise<string[]> {
  const roots = new Set<string>();
  async function visit(root: string) {
    if (roots.has(root)) return;
    roots.add(root);
    const file = join(root, "package.json");
    const metadata = packageDependencies.parse(
      JSON.parse(await readFile(file, "utf8")),
    );
    for (const name of new Set(
      root === directory && direct
        ? direct
        : [
            ...Object.keys(metadata.dependencies ?? {}),
            ...Object.keys(metadata.optionalDependencies ?? {}),
            ...Object.keys(metadata.peerDependencies ?? {}),
          ],
    )) {
      const dependency = installedPackageManifest(name, file);
      if (dependency) {
        const visible = dirname(dependency);
        await visit(await realpath(visible));
        // Node reads package.json through the installation path before following the module's link.
        roots.add(visible);
      }
    }
  }
  await visit(directory);
  return [...roots];
}
