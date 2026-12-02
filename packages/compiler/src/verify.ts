import { dirname } from "node:path";
import type { SourceAnalysis } from "./analyze-source.ts";
import type { CheckResult } from "./contracts.ts";
import { inspect } from "./components/inspect.ts";
export async function verify(
  packageDir: string,
  analysis: SourceAnalysis,
): Promise<CheckResult> {
  const final = await inspect(
    packageDir,
    dirname(packageDir),
    analysis.modules,
    "final",
  );
  const issues = final.diagnostics.map((item) =>
    item.file
      ? { ...item, file: analysis.sourceFiles.get(item.file) ?? item.file }
      : item,
  );
  const [first, ...rest] = issues;
  if (first) return { passed: false, issues: [first, ...rest] };
  for (const [field, message] of [
    ["inputSchema", "Public input schema"],
    ["skillGroups", "Skill references"],
    ["tools", "Agent tool parameters"],
  ] as const) {
    if (JSON.stringify(final[field]) !== JSON.stringify(analysis[field]))
      return {
        passed: false,
        issues: [
          {
            code: "UNSTABLE_DEFINITION",
            file: "loom.yaml",
            message: `${message} changed after final preparation`,
          },
        ],
      };
  }
  return { passed: true };
}
