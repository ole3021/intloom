import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, check } from "@intloom/compiler";
import { startServer } from "@intloom/kernel";
import { executeLoom } from "../../executor-skill/scripts/execute.mjs";

const caseDirectory = path.dirname(fileURLToPath(import.meta.url));
const experimentDirectory = path.resolve(caseDirectory, "../..");
const logs = path.join(experimentDirectory, "logs");
const source = path.join(caseDirectory, "loom");
const runSetId = `nl-${Date.now()}`;
const fixtures = [
  {
    id: "lowest-compliant",
    input: {
      vendors: [
        { id: "alpha", monthly: 3, setup: 20, secure: true },
        { id: "beta", monthly: 2, setup: 100, secure: true },
        { id: "cheap", monthly: 1, setup: 0, secure: false },
      ],
      seats: 10,
      budget: 500,
      securityRequired: true,
    },
    expected: {
      id: "beta",
      status: "recommended",
      costs: [380, 340, 120],
      eligible: [true, true, false],
      riskIds: ["cheap"],
    },
  },
  {
    id: "security-rejection",
    input: {
      vendors: [{ id: "unsafe", monthly: 1, setup: 0, secure: false }],
      seats: 10,
      budget: 500,
      securityRequired: true,
    },
    expected: {
      id: null,
      status: "rejected",
      costs: [120],
      eligible: [false],
      riskIds: ["unsafe"],
    },
  },
  {
    id: "budget-rejection",
    input: {
      vendors: [{ id: "expensive", monthly: 25, setup: 0, secure: true }],
      seats: 10,
      budget: 1000,
      securityRequired: true,
    },
    expected: {
      id: null,
      status: "rejected",
      costs: [3000],
      eligible: [false],
      riskIds: ["expensive"],
    },
  },
  {
    id: "optional-security",
    input: {
      vendors: [
        { id: "safe", monthly: 3, setup: 0, secure: true },
        { id: "cheap", monthly: 1, setup: 0, secure: false },
      ],
      seats: 10,
      budget: 500,
      securityRequired: false,
    },
    expected: {
      id: "cheap",
      status: "recommended",
      costs: [360, 120],
      eligible: [true, true],
      riskIds: ["cheap"],
    },
  },
  {
    id: "tie-by-id",
    input: {
      vendors: [
        { id: "z", monthly: 1, setup: 0, secure: true },
        { id: "a", monthly: 1, setup: 0, secure: true },
      ],
      seats: 10,
      budget: 500,
      securityRequired: true,
    },
    expected: {
      id: "a",
      status: "recommended",
      costs: [120, 120],
      eligible: [true, true],
      riskIds: [],
    },
  },
  {
    id: "missing-input",
    input: { vendors: [], budget: 500, securityRequired: true },
    expected: { validationFailure: true },
  },
];

async function hashDirectory(directory) {
  const digest = createHash("sha256");
  async function visit(at, prefix = "") {
    for (const item of (await readdir(at, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      const relative = path.join(prefix, item.name);
      if (item.isDirectory()) await visit(path.join(at, item.name), relative);
      else {
        digest.update(relative);
        digest.update(await readFile(path.join(at, item.name)));
      }
    }
  }
  await visit(directory);
  return digest.digest("hex");
}

async function evaluate(fixture, raw, runtime, workDir) {
  const succeeded =
    runtime === "kernel"
      ? raw.execution?.status === "succeeded"
      : raw.status === "succeeded";
  if (fixture.expected.validationFailure) {
    assert.equal(succeeded, false);
    assert.equal((raw.files ?? []).length, 0);
    assert.equal((await readdir(workDir)).includes("report.json"), false);
    return { passed: true, assertions: 3, expectedValidationFailure: true };
  }
  assert.equal(succeeded, true);
  const json = JSON.parse(
    await readFile(path.join(workDir, "report.json"), "utf8"),
  );
  const markdown = await readFile(path.join(workDir, "report.md"), "utf8");
  assert.deepEqual(json, raw.value);
  assert.equal(json.status, fixture.expected.status);
  assert.equal(json.recommendedId, fixture.expected.id);
  assert.deepEqual(
    json.vendors.map((vendor) => vendor.annualCost),
    fixture.expected.costs,
  );
  assert.deepEqual(
    json.vendors.map((vendor) => vendor.eligible),
    fixture.expected.eligible,
  );
  assert.deepEqual(
    json.vendors.map((vendor) => vendor.sourceId),
    fixture.input.vendors.map((vendor) => vendor.id),
  );
  assert.deepEqual(
    json.vendors
      .filter((vendor) => vendor.risks.length)
      .map((vendor) => vendor.id),
    fixture.expected.riskIds,
  );
  assert.ok(json.limitations.some((line) => /synthetic/i.test(line)));
  assert.ok(json.limitations.some((line) => /taxes.*excluded/i.test(line)));
  assert.match(markdown, /Synthetic/);
  assert.match(markdown, /Taxes are excluded/);
  for (const vendor of json.vendors) {
    assert.ok(markdown.includes(JSON.stringify(vendor.sourceId)));
    assert.ok(markdown.includes(vendor.annualCost.toFixed(2)));
  }
  if (json.status === "rejected")
    assert.match(markdown, /recommendation rejected/);
  assert.equal(raw.files.length, 2);
  return {
    passed: true,
    assertions:
      13 + 2 * json.vendors.length + (json.status === "rejected" ? 1 : 0),
    value: json,
  };
}

await mkdir(logs, { recursive: true });
const compilerStart = performance.now();
const checked = await check(source);
const built = checked.passed
  ? await build(source)
  : { built: false, issues: checked.issues };
const compiler = {
  check: checked,
  build: built,
  durationMs: performance.now() - compilerStart,
};
await writeFile(
  path.join(logs, `${runSetId}-compiler.json`),
  JSON.stringify(compiler, null, 2) + "\n",
);
const runs = [];
if (built.built) {
  const packageSha256 = await hashDirectory(built.outputDir);
  for (const fixture of fixtures) {
    for (const runtime of fixture.id === "optional-security"
      ? ["external", "kernel"]
      : ["kernel", "external"]) {
      const runId = `${runSetId}-${runtime}-${fixture.id}`;
      const workDir = path.join(logs, `${runId}.artifact`);
      await mkdir(workDir);
      const started = performance.now();
      let raw;
      if (runtime === "kernel") {
        const dataDir = await mkdtemp(path.join(tmpdir(), "nl-loom-kernel-"));
        const server = await startServer({ dataDir });
        try {
          const { loom } = await server.loadLoom({
            directory: built.outputDir,
          });
          const { runId: kernelRunId } = await server.startRun({
            loom,
            input: fixture.input,
            workDir,
          });
          raw = await server.waitRun(kernelRunId);
        } finally {
          await server.stop();
        }
      } else
        raw = await executeLoom({
          directory: built.outputDir,
          input: fixture.input,
          workDir,
        });
      const executionTimeMs = performance.now() - started;
      const rawPath = path.join(logs, `${runId}.json`);
      await writeFile(rawPath, JSON.stringify(raw, null, 2) + "\n");
      let independent;
      try {
        independent = await evaluate(fixture, raw, runtime, workDir);
      } catch (error) {
        independent = { passed: false, error: error.message };
      }
      runs.push({
        caseId: "natural-language-authoring",
        groupId: runtime === "kernel" ? "C" : "D",
        runId,
        fixture: fixture.id,
        model: null,
        modelCalls: 0,
        tokenUsage: { inputTokens: 0, outputTokens: 0 },
        configuration: { runtime, liveModel: false },
        packageSha256,
        packageUnchanged:
          packageSha256 === (await hashDirectory(built.outputDir)),
        executionTimeMs,
        runtimeReportedSuccess:
          runtime === "kernel"
            ? raw.execution.status === "succeeded"
            : raw.status === "succeeded",
        internalAcceptanceResult: {
          kind: "input/output Schema; no standalone business Acceptance hook",
        },
        independentEvaluationResult: independent,
        failureReason: independent.passed ? null : independent.error,
        humanIntervention: 0,
        cost: { modelUsd: 0, totalUsd: null },
        artifacts: { raw: rawPath, directory: workDir },
      });
    }
  }
}
const equality = [];
for (const fixture of fixtures.filter(
  (fixture) => !fixture.expected.validationFailure,
)) {
  const pair = runs.filter((row) => row.fixture === fixture.id);
  if (pair.length === 2) {
    let equal = true;
    for (const file of ["report.json", "report.md"]) {
      const values = await Promise.all(
        pair.map((row) =>
          readFile(path.join(row.artifacts.directory, file), "utf8"),
        ),
      );
      equal &&= values[0] === values[1];
    }
    equality.push({ fixture: fixture.id, equalFiles: equal });
  }
}
const authoredFiles = [
  "requirements.md",
  "loom/package.json",
  "loom/loom.yaml",
  "loom/README.md",
  "loom/src/main.ts",
];
const lineCounts = Object.fromEntries(
  await Promise.all(
    authoredFiles.map(async (file) => [
      file,
      (await readFile(path.join(caseDirectory, file), "utf8"))
        .trimEnd()
        .split("\n").length,
    ]),
  ),
);
const authoringStart = JSON.parse(
  await readFile(path.join(caseDirectory, "authoring-start.json"), "utf8"),
);
const result = {
  caseId: "natural-language-authoring",
  runSetId,
  sourceMethod:
    "Current Codex agent translated the saved Markdown requirements once; the generated source package was persisted and reused.",
  authoring: {
    ...authoringStart,
    verificationCompletedAt: new Date().toISOString(),
    elapsedWallTimeMs:
      Date.now() - Date.parse(authoringStart.sourceAuthoringStartedAt),
    timingLimitation:
      "Approximate wall time includes tool execution and orchestration; excludes earlier documentation reading; not a human-development benchmark.",
    model: null,
    tokenUsage: null,
    monetaryCost: null,
    lineCounts,
    sourceFiles: authoredFiles.length,
  },
  compiler,
  runs,
  equality,
  summary: {
    compiled: built.built,
    executions: runs.length,
    independentChecksPassed: runs.filter(
      (row) => row.independentEvaluationResult.passed,
    ).length,
    expectedInputRejections: runs.filter(
      (row) => row.independentEvaluationResult.expectedValidationFailure,
    ).length,
    artifactPairsEqual: equality.filter((row) => row.equalFiles).length,
  },
  limitations: [
    "No human-authored comparison exists; the main experiment was also agent-authored.",
    "A small deterministic Code package is not evidence that arbitrary natural-language requirements compile correctly.",
    "Operational assumptions were added by the author and recorded in requirements.md, not inferred or validated by Compiler.",
    "External execution shares the SDK and Zod but does not call Kernel.",
    "No live model is invoked at execution; authoring model usage is unmetered.",
    "Tests were authored separately from the package but in the same agent session; no blinded expert quality review.",
    "This is an exploratory target-format check, not a statistical cost or quality comparison.",
  ],
};
await writeFile(
  path.join(experimentDirectory, "results/natural-language-authoring.json"),
  JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(result.summary));
