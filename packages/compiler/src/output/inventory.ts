import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import type { LoomArtifact } from "@intloom/loom-sdk/framework";
import type { CompilerIssue } from "../contracts.ts";
import { excludedFromArchive } from "../resources/archive.ts";
import { packagePath } from "../project/resolve.ts";

export async function inventory(stage: string): Promise<LoomArtifact["files"]> {
  const paths: string[] = [];
  for (const entry of await readdir(stage, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    const path = packagePath(
      relative(stage, join(entry.parentPath, entry.name)),
    );
    if (!entry.isFile() || excludedFromArchive(path))
      throw new Error(`Invalid artifact file: ${path}`);
    paths.push(path);
  }
  const files: LoomArtifact["files"] = [];
  for (const path of paths.sort()) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(join(stage, path)))
      hash.update(chunk);
    files.push({ path, sha256: hash.digest("hex") });
  }
  return files;
}

export function artifactChange(
  phase: "initial" | "final",
  expected: LoomArtifact["files"],
  actual: LoomArtifact["files"],
  additions?: ReadonlySet<string>,
): CompilerIssue | undefined {
  const original = new Map(expected.map(({ path, sha256 }) => [path, sha256]));
  for (const { path, sha256 } of actual) {
    if (original.get(path) === sha256) original.delete(path);
    else if (original.has(path) || !additions?.has(path)) return changed(path);
  }
  const missing = original.keys().next().value;
  if (missing) return changed(missing);
  function changed(file: string) {
    return {
      code: "UNSTABLE_ARTIFACT",
      file,
      message: `The ${phase} definition load changed '${file}' in the prepared package.`,
      suggestion:
        "Keep module initialization free of file writes. Generate resources before building or during execution.",
    };
  }
}
