import type { CheckResult, InspectResult } from "./contracts.ts";
import { argumentIssues, prepare } from "./prepare.ts";

export function check(projectDir: string): Promise<CheckResult>;
export async function check(
  projectDir: string,
  ...extra: unknown[]
): Promise<CheckResult> {
  const result = await inspectProject(projectDir, extra[0]);
  return result.passed
    ? { passed: true, ...(result.warnings && { warnings: result.warnings }) }
    : result;
}

export function inspect(projectDir: string): Promise<InspectResult>;
export async function inspect(
  projectDir: string,
  ...extra: unknown[]
): Promise<InspectResult> {
  return inspectProject(projectDir, extra[0]);
}

async function inspectProject(
  projectDir: string,
  options: unknown,
): Promise<InspectResult> {
  const issues = argumentIssues(projectDir, options);
  if (issues) return { passed: false, issues };
  const result = await prepare(projectDir, "check");
  return "issues" in result
    ? { passed: false, issues: result.issues }
    : { passed: true, ...result };
}
