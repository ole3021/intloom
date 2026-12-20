import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { CompiledLoom } from "@intloom/loom-sdk/framework";
import { artifactChange, inventory } from "./inventory.ts";
import { dirname } from "node:path";
import type { SourceAnalysis } from "../analyze-source.ts";
import type { CheckResult } from "../contracts.ts";
import { inspect } from "../components/inspect.ts";
export async function verify(
  packageDir: string,
  manifest: CompiledLoom,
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
    ["inputSchemaOwner", "Public input schema location"],
    ["definition", "Entry definition"],
    ["fromEntryInput", "Input adapter"],
    ["skillGroups", "Skill references"],
    ["tools", "Agent tool parameters"],
  ] as const) {
    if (isDeepStrictEqual(final[field], analysis[field])) continue;
    let subject: string = message;
    if (field === "definition" && final.definition) {
      const { entryAgent, steps } = final.definition;
      const step = analysis.definition.steps?.find(
        ({ name, agent }, index) =>
          name === steps?.[index]?.name &&
          !isDeepStrictEqual(agent, steps[index]?.agent),
      );
      if (step)
        subject = `Model purpose or reasoning suggestion for Step '${step.name}'`;
      else if (!isDeepStrictEqual(analysis.definition.entryAgent, entryAgent))
        subject = "Agent model purpose or reasoning suggestion";
    }
    return {
      passed: false,
      issues: [
        {
          code: "UNSTABLE_DEFINITION",
          file: "loom.yaml",
          message: `${subject} changed after final preparation`,
        },
      ],
    };
  }
  const change = artifactChange(
    "final",
    [
      ...manifest.artifact.files,
      {
        path: "loom.json",
        sha256: createHash("sha256")
          .update(`${JSON.stringify(manifest, null, 2)}\n`)
          .digest("hex"),
      },
    ],
    await inventory(packageDir),
  );
  if (change) return { passed: false, issues: [change] };
  return { passed: true };
}
