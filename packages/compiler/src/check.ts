import type { CheckResult, InspectResult } from "./contracts.ts";
import { argumentIssues, prepare } from "./prepare.ts";

export function check(sourceDir: string): Promise<CheckResult>;
export async function check(
  sourceDir: string,
  ...extra: unknown[]
): Promise<CheckResult> {
  const result = await inspectSource(sourceDir, extra[0]);
  return result.passed
    ? { passed: true, ...(result.warnings && { warnings: result.warnings }) }
    : result;
}

export function inspect(sourceDir: string): Promise<InspectResult>;
export async function inspect(
  sourceDir: string,
  ...extra: unknown[]
): Promise<InspectResult> {
  return inspectSource(sourceDir, extra[0]);
}

async function inspectSource(
  sourceDir: string,
  options: unknown,
): Promise<InspectResult> {
  const issues = argumentIssues(sourceDir, options);
  if (issues) return { passed: false, issues };
  const result = await prepare(sourceDir, "check");
  return "issues" in result
    ? { passed: false, issues: result.issues }
    : { passed: true, ...result };
}
