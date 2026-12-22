import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type CompiledLoom,
  formatStepPath,
  walkWorkflow,
} from "@intloom/loom-sdk/framework";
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
  if (!isDeepStrictEqual(final.skillGroups, analysis.skillGroups))
    return {
      passed: false,
      issues: [
        {
          code: "UNSTABLE_DEFINITION",
          file: "loom.yaml",
          message: "Skill references changed after final preparation",
        },
      ],
    };
  for (const [id, before] of Object.entries(analysis.entries)) {
    const after = final.entries[id];
    for (const [field, message] of [
      ["entryKind", "Entry kind"],
      ["inputSchema", "Public input schema"],
      ["inputSchemaOwner", "Public input schema location"],
      ["definition", "Entry definition"],
      ["fromEntryInput", "Input adapter"],
      ["tools", "Agent tool parameters"],
    ] as const) {
      if (isDeepStrictEqual(after?.[field], before[field])) continue;
      let subject: string = message;
      if (field === "definition" && after) {
        const { entryAgent, steps } = after.definition;
        const compared = new Map(
          Array.from(walkWorkflow(steps ?? []), ({ node, path }) => [
            formatStepPath(path),
            node,
          ]),
        );
        const step = Array.from(
          walkWorkflow(before.definition.steps ?? []),
        ).find(({ node, path }) => {
          const other = compared.get(formatStepPath(path));
          return (
            node.kind === "agent" &&
            other?.kind === "agent" &&
            !isDeepStrictEqual(node.agent, other.agent)
          );
        });
        if (step)
          subject = `Model purpose or reasoning suggestion for Step '${formatStepPath(step.path)}'`;
        else if (!isDeepStrictEqual(before.definition.entryAgent, entryAgent))
          subject = "Agent model purpose or reasoning suggestion";
      }
      return {
        passed: false,
        issues: [
          {
            code: "UNSTABLE_DEFINITION",
            file: "loom.yaml",
            ...("entries" in manifest && { path: ["entries", id] }),
            message: `${subject} changed after final preparation`,
          },
        ],
      };
    }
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
