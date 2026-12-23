import { resolve } from "node:path";
import type { BuildResult } from "./contracts.ts";
import { argumentIssues, prepare } from "./prepare.ts";

export function build(sourceDir: string): Promise<BuildResult>;
export async function build(
  sourceDir: string,
  ...extra: unknown[]
): Promise<BuildResult> {
  const issues = argumentIssues(sourceDir, extra[0]);
  if (issues) return { built: false, issues };
  const outputDir = resolve(sourceDir, "dist");
  const result = await prepare(sourceDir, "build");
  return "issues" in result
    ? { built: false, issues: result.issues }
    : { built: true, outputDir, ...result };
}
