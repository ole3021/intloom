import { resolve } from "node:path";
import type { BuildOptions, BuildResult } from "./contracts.ts";
import { prepare } from "./prepare.ts";
import { writeOutput } from "./write-output.ts";
export async function build(
  projectDir: string,
  _options?: BuildOptions,
): Promise<BuildResult> {
  const outputDir = resolve(projectDir, "dist");
  const result = await prepare(projectDir, async (packageDir, loomJson) => {
    await writeOutput(packageDir, outputDir);
    return { built: true, outputDir, loomJson } as const;
  });
  return "issues" in result
    ? { built: false, issues: result.issues }
    : result.value;
}
