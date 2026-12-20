import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const sets = [];
for (const file of [
  "replay",
  "faults",
  "live",
  "replay-v2",
  "live-v2",
  "live-completion",
]) {
  try {
    const data = JSON.parse(
      await readFile(root + "results/" + file + ".json", "utf8"),
    );
    const rows = [];
    for (const caseId of [...new Set(data.records.map((x) => x.caseId))])
      for (const groupId of ["A", "B", "C", "D"]) {
        const r = data.records.filter(
          (x) => x.caseId === caseId && x.groupId === groupId,
        );
        if (!r.length) continue;
        rows.push({
          caseId,
          groupId,
          runs: r.length,
          modelCalls: r.reduce(
            (n, x) => n + (x.tokenUsage?.modelCalls ?? 0),
            0,
          ),
          runtimeSucceeded: r.filter((x) => x.runtimeReportedSuccess).length,
          internalAccepted: r.filter((x) => x.acceptanceResult).length,
          independentPassed: r.filter((x) => x.independentEvaluation.passed)
            .length,
          meanMs: r.reduce((n, x) => n + x.executionTimeMs, 0) / r.length,
          failedCheckCount: r.reduce(
            (n, x) => n + (x.independentEvaluation.criticalDefects ?? 0),
            0,
          ),
          failures: r
            .filter((x) => x.failureReason)
            .map((x) => ({ runId: x.runId, failure: x.failureReason })),
          unknownActualCost: true,
        });
      }
    sets.push({ dataset: file, rows });
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
async function metrics(path) {
  let files = 0,
    lines = 0,
    codeLines = 0;
  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (["dist", "node_modules", "results", "logs", "test"].includes(e.name))
        continue;
      const p = dir + "/" + e.name;
      if (e.isDirectory()) await walk(p);
      else if (/\.(ts|mjs|js|md|json|yaml)$/.test(e.name)) {
        const text = await readFile(p, "utf8");
        files++;
        lines += text.split("\n").filter((x) => x.trim()).length;
        if (/\.(ts|mjs|js)$/.test(e.name))
          codeLines += text.split("\n").filter((x) => x.trim()).length;
      }
    }
  }
  await walk(root + path);
  return { path, files, nonblankLines: lines, nonblankCodeLines: codeLines };
}
const development = [];
for (const c of ["long-running-agents", "planner-generator-evaluator"])
  for (const g of ["harness", "skill", "loom"])
    development.push(await metrics("cases/" + c + "/" + g));
development.push(await metrics("executor-skill"));
development.push(await metrics("evaluation"));
development.push(await metrics("scripts"));
let liveBudget = null;
try {
  liveBudget = JSON.parse(
    await readFile(root + "logs/live-budget.json", "utf8"),
  );
} catch {}
await writeFile(
  root + "results/summary.json",
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      sets,
      development,
      liveBudget,
      interpretation:
        "Dataset types must not be pooled. Replay repeats are deterministic mechanics, not independent AI quality trials. LOC is descriptive and depends on formatting; shared orchestration/evaluation and framework maintenance are excluded from package counts.",
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify(
    sets.map((s) => ({
      dataset: s.dataset,
      rows: s.rows.map(
        ({
          caseId,
          groupId,
          runs,
          modelCalls,
          runtimeSucceeded,
          internalAccepted,
          independentPassed,
        }) => ({
          caseId,
          groupId,
          runs,
          modelCalls,
          runtimeSucceeded,
          internalAccepted,
          independentPassed,
        }),
      ),
    })),
    null,
    2,
  ),
);
