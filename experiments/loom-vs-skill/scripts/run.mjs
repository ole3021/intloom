import {
  mkdir,
  readFile,
  writeFile,
  readdir,
  copyFile,
} from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { executeLoom } from "../executor-skill/scripts/execute.mjs";
import { createReplay } from "./replay.mjs";
import { createContext } from "./context.mjs";
import { evaluate } from "../evaluation/evaluate.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
async function packageHash(dir) {
  const hash = createHash("sha256");
  async function walk(base, prefix = "") {
    for (const e of (await readdir(base, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      if (e.isDirectory())
        await walk(base + "/" + e.name, prefix + e.name + "/");
      else {
        hash.update(prefix + e.name);
        hash.update(await readFile(base + "/" + e.name));
      }
    }
  }
  await walk(dir);
  return hash.digest("hex");
}
const live = process.argv.includes("--live");
const revision = process.argv.includes("--revision-v2");
const onlyCase = process.argv.find((x) => x.startsWith("--case="))?.slice(7);
const onlyGroup = process.argv.find((x) => x.startsWith("--group="))?.slice(8);
const label = process.argv.find((x) => x.startsWith("--label="))?.slice(8);
const faults = process.argv.includes("--faults");
const mode =
  label ??
  (live ? (revision ? "live-v2" : "live") : faults ? "faults" : "replay");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const records = [];
const conditions = faults
  ? [
      "schema",
      "omitted_step",
      "false_success",
      "interrupted",
      "tool_failure",
      "dependency_unavailable",
      "acceptance_failure",
      "budget",
      "missing_input",
      "workflow_constraint",
    ]
  : ["none"];
const phases =
  faults || live ? ["smoke"] : ["smoke", "formal-1", "formal-2", "formal-3"];
for (const phase of phases)
  for (const caseId of ["planner-generator-evaluator", "long-running-agents"])
    for (const fault of conditions) {
      const orders = {
        smoke: ["A", "C", "B", "D"],
        "formal-1": ["D", "B", "C", "A"],
        "formal-2": ["B", "A", "D", "C"],
        "formal-3": ["C", "D", "A", "B"],
      };
      for (const groupId of orders[phase]) {
        if (
          (onlyCase && caseId !== onlyCase) ||
          (onlyGroup && groupId !== onlyGroup)
        )
          continue;
        const runId = `${mode}-${caseId}-${groupId}-${phase}-${fault}-${stamp}`;
        const runRoot = root + "runs/" + runId,
          workDir = runRoot + "/work";
        await mkdir(workDir, { recursive: true });
        const caseRoot =
          root + "cases/" + caseId + (revision ? "/revision-v2" : "");
        const input =
          caseId === "long-running-agents"
            ? { goal: "Build a tested incremental ledger module.", workDir }
            : {
                goal: "Recommend the lowest-cost eligible fictional vendor.",
                workDir,
                seats: 12,
                budget: 15000,
                securityRequired: true,
                vendors: [
                  { id: "cedar", monthly: 60, setup: 500, secure: true },
                  { id: "birch", monthly: 40, setup: 0, secure: false },
                  { id: "maple", monthly: 70, setup: 100, secure: true },
                ],
              };
        if (fault === "missing_input") delete input.goal;
        const model = live
          ? (await import("./model.mjs")).createModel({
              mode: "live",
              caseId,
              workDir,
              logFile: root + "logs/" + runId + "-model.json",
              maxCalls: 6,
            })
          : createReplay({ fault, maxCalls: fault === "budget" ? 2 : 6 });
        const invoked = model.invoke ?? model.invokeAgent;
        let runtime = { status: "failed" },
          kernel;
        const context = createContext(workDir);
        const started = performance.now();
        try {
          if (groupId === "C") {
          const { openRuntime } = await import("../../../packages/kernel/dist/runtime.js");
            kernel = await openRuntime(
              {
                dataDir: runRoot + "/kernel",
                modelOverrides: {
                  default: {
                    id: live ? "gpt-6-astra" : "deterministic-fixture",
                  },
                },
              },
              (req) => invoked(req),
            );
            const { loom } = await kernel.loadLoom({
              directory: caseRoot + "/loom/dist",
            });
            const { runId: nativeRunId } = await kernel.startRun({
              loom,
              input,
              workDir,
            });
            const result = await kernel.waitRun(nativeRunId);
            runtime = {
              status: result.execution.status,
              value: result.value,
              error: result.execution.error,
              nativeRunId,
              result,
              exes: (await kernel.listExes({ runId: nativeRunId })).entries,
            };
          } else if (groupId === "D")
            runtime = await executeLoom({
              directory: caseRoot + "/loom/dist",
              input,
              workDir,
              invokeAgent: invoked,
              maxAgentCalls: 6,
            });
          else {
            const script =
              caseRoot +
              (groupId === "A"
                ? "/harness/runner.mjs"
                : "/skill/scripts/runner.mjs");
            const { run } = await import(pathToFileURL(script));
            const knowledge = await readFile(
              caseRoot + "/knowledge.md",
              "utf8",
            );
            runtime = {
              status: "succeeded",
              value: await run({
                input,
                invokeAgent: invoked,
                context: context.context,
                knowledge,
              }),
            };
          }
        } catch (e) {
          runtime = {
            status: "failed",
            error: { name: e.name, message: e.message },
          };
        } finally {
          if (kernel) await kernel.stop();
        }
        const executionTimeMs = performance.now() - started;
        let independent;
        try {
          independent = await evaluate({ caseId, workDir, input });
        } catch (e) {
          independent = { passed: false, error: e.message, checks: [] };
        }
        const artifactDir = root + "results/artifacts/" + runId;
        await mkdir(artifactDir, { recursive: true });
        const artifacts = [];
        for (const name of await readdir(workDir)) {
          if (!/\.(json|mjs|md)$/.test(name)) continue;
          await copyFile(workDir + "/" + name, artifactDir + "/" + name);
          const bytes = await readFile(workDir + "/" + name);
          artifacts.push({
            path: "results/artifacts/" + runId + "/" + name,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          });
        }
        const accepted =
          runtime.status === "succeeded" &&
          (runtime.value?.accepted === true ||
            runtime.value?.data?.accepted === true);
        const acceptanceStatus = accepted
          ? "passed"
          : JSON.stringify(runtime.error ?? {}).includes("ACCEPTANCE:")
            ? "failed"
            : "not_reached";
        const record = {
          caseId,
          groupId,
          runId,
          phase,
          mode,
          revision: revision ? "v2" : "v1",
          fault,
          model: live ? "gpt-6-astra" : null,
          actualModelVersion: null,
          configuration: {
            reasoning: live ? "low" : null,
            maxAgentCalls: 6,
            isolatedDirectory: true,
            sharedProfessionalKnowledge: true,
            kernelAdapter:
              groupId === "C" ? "internal openRuntime test seam" : null,
          },
          loomPackageHash:
            groupId === "C" || groupId === "D"
              ? await packageHash(caseRoot + "/loom/dist")
              : null,
          tokenUsage: live ? model.counts : null,
          executionTimeMs,
          toolCalls:
            groupId === "C" ? null : (runtime.counts ?? context.counts),
          adapterCalls: model.counts?.adapterCalls ?? model.counts?.modelCalls,
          acceptanceResult: accepted,
          acceptanceStatus,
          independentEvaluation: independent,
          runtimeReportedSuccess: runtime.status === "succeeded",
          failureReason: runtime.error ?? null,
          humanIntervention: 0,
          cost: {
            actualUsd: null,
            estimatedUsd: live ? (model.counts?.estimatedCostUsd ?? null) : 0,
            method: live
              ? "sensitivity estimate, not verified tariff"
              : "No model calls",
          },
          artifacts,
        };
        records.push(record);
        await writeFile(
          root + "logs/" + runId + ".json",
          JSON.stringify(
            { input, runtime, modelRecords: model.records, record },
            null,
            2,
          ) + "\n",
        );
        await writeFile(
          root + "results/" + mode + ".json",
          JSON.stringify(
            { baseline: "2919f13e0de843e2c036c3068b5b6e7e2bd01e40", records },
            null,
            2,
          ) + "\n",
        );
        console.log(
          JSON.stringify({
            caseId,
            groupId,
            phase,
            fault,
            status: runtime.status,
            accepted,
            external: independent.passed,
            durationMs: Math.round(executionTimeMs),
            failure: runtime.error?.message?.slice(0, 120),
          }),
        );
      }
    }
