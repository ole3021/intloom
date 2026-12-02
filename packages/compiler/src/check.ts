import type { CheckOptions, CheckResult } from "./contracts.ts";
import { prepare } from "./prepare.ts";
export async function check(
  projectDir: string,
  _options?: CheckOptions,
): Promise<CheckResult> {
  const result = await prepare(
    projectDir,
    async () => ({ passed: true }) as const,
  );
  return "issues" in result
    ? { passed: false, issues: result.issues }
    : result.value;
}
