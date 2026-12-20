import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const caseDirectory = path.dirname(fileURLToPath(import.meta.url));
const experimentDirectory = path.resolve(caseDirectory, "../..");
const logs = path.join(experimentDirectory, "logs");
const results = path.join(experimentDirectory, "results");
const paths = {
  A: path.join(caseDirectory, "custom-harness/run.mjs"),
  B: path.join(caseDirectory, "skill/scripts/run.mjs"),
};
const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
assert.equal(digest(paths.A), digest(paths.B));
mkdirSync(results, { recursive: true });
const runs = [];
for (const [group, phase, suffix] of [
  ["A", "smoke", "smoke"],
  ["B", "smoke", "smoke"],
  ["B", "formal", 1],
  ["A", "formal", 1],
  ["A", "formal", 2],
  ["B", "formal", 2],
  ["B", "formal", 3],
  ["A", "formal", 3],
]) {
  const id = `parallel-${group}-${suffix}`;
  const resultPath = path.join(logs, `${id}.result.json`);
  if (!existsSync(resultPath))
    execFileSync(process.execPath, [paths[group], logs, id, group, phase], {
      encoding: "utf8",
      timeout: 60000,
    });
  const row = JSON.parse(readFileSync(resultPath, "utf8"));
  if (!row.artifacts.artifactDirectory) {
    row.artifacts.artifactDirectory = path.join(logs, `${id}.artifact`);
    mkdirSync(row.artifacts.artifactDirectory, { recursive: true });
    for (const item of [
      "src",
      "progress",
      "requirements.json",
      "external-evaluation.test.mjs",
    ])
      cpSync(
        path.join(row.artifacts.workDirectory, "seed", item),
        path.join(row.artifacts.artifactDirectory, item),
        { recursive: true },
      );
    writeFileSync(resultPath, JSON.stringify(row, null, 2) + "\n");
  }
  runs.push(row);
}
const summary = {
  caseId: "parallel-agents",
  date: "2026-12-10",
  evidenceLevel: "deterministic_git_coordination",
  harnessSha256: digest(paths.A),
  skillHarnessSha256: digest(paths.B),
  independentRuns: true,
  executionOrder: runs.map((row) => row.runId),
  groups: [
    ...["A", "B"].map((groupId) => ({
      groupId,
      status: "executed",
      smokeRuns: 1,
      formalRuns: 3,
      independentSuccesses: runs.filter(
        (row) =>
          row.groupId === groupId && row.independentEvaluationResult.success,
      ).length,
    })),
    {
      groupId: "C",
      status: "not_executed",
      reason:
        "No native parallel workflow mechanism is exercised here; implementing concurrent workers inside Code would measure custom-harness capability.",
    },
    {
      groupId: "D",
      status: "not_executed",
      reason: "No same-package parallel Loom baseline exists for this case.",
    },
  ],
  totals: {
    completed: runs.length,
    independentlySuccessful: runs.filter(
      (row) => row.independentEvaluationResult.success,
    ).length,
    recoverySuccesses: runs.filter((row) => row.recoverySuccess).length,
    pushRejections: runs.reduce((sum, row) => sum + row.pushRejections, 0),
    modelCalls: 0,
  },
  limitations: [
    "No LLM workers",
    "Process recovery is not model context recovery",
    "Different module claims do not test duplicate-claim exclusion",
    "Shared host rather than containers",
    "Same author created workers and external tests",
    "No statistical model-success inference",
    "The initial A smoke preceded artifact-copy instrumentation; its original outputs were copied after execution without changing results",
  ],
  runs,
};
writeFileSync(
  path.join(results, "parallel-agents.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
console.log(JSON.stringify(summary.totals));
