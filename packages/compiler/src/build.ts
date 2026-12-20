import { resolve } from "node:path";
import type { BuildResult } from "./contracts.ts";
import { argumentIssues, prepare } from "./prepare.ts";

export function build(projectDir: string): Promise<BuildResult>;
export async function build(
  projectDir: string,
  ...extra: unknown[]
): Promise<BuildResult> {
  const issues = argumentIssues(projectDir, extra[0]);
  if (issues) return { built: false, issues };
  const outputDir = resolve(projectDir, "dist");
  const result = await prepare(projectDir, "build");
  return "issues" in result
    ? { built: false, issues: result.issues }
    : { built: true, outputDir, ...result };
}
