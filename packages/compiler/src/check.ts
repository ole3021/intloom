import type { CheckResult } from "./contracts.ts";
import { argumentIssues, prepare } from "./prepare.ts";

export function check(projectDir: string): Promise<CheckResult>;
export async function check(
  projectDir: string,
  ...extra: unknown[]
): Promise<CheckResult> {
  const issues = argumentIssues(projectDir, extra[0]);
  if (issues) return { passed: false, issues };
  const result = await prepare(projectDir, "check");
  return "issues" in result
    ? { passed: false, issues: result.issues }
    : { passed: true, ...(result.warnings && { warnings: result.warnings }) };
}
