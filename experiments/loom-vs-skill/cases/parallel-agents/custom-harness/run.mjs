import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const self = fileURLToPath(import.meta.url);
const ids = ["trim", "parse", "summarize"];
const sources = {
  trim: `export function trim(text) { return text.split(/\\r?\\n/).map(line => line.trim()).filter(Boolean); }\n`,
  parse: `export function parse(line) { const [name, raw, ...extra] = line.split(','); const amount = Number(raw); if (!name || raw === undefined || raw.trim() === '' || extra.length || !Number.isFinite(amount)) throw new Error('INVALID_RECORD'); return { name, amount }; }\n`,
  summarize: `export function summarize(records) { return records.reduce((result, item) => { result.count += 1; result.total += item.amount; return result; }, { count: 0, total: 0 }); }\n`,
};
const unitChecks = {
  trim: `assert.deepEqual(module.trim(' a,2 \\r\\n\\n b,3 '), ['a,2','b,3']);`,
  parse: `assert.deepEqual(module.parse('a,2'), {name:'a',amount:2}); assert.throws(() => module.parse('a,no'));`,
  summarize: `assert.deepEqual(module.summarize([{name:'a',amount:2},{name:'b',amount:-1}]), {count:2,total:1});`,
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function git(cwd, args) {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=Loom Experiment",
      "-c",
      "user.email=experiment@example.invalid",
      ...args,
    ],
    {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
    },
  ).trim();
}

async function worker(root, id, mode) {
  const dir = path.join(root, id);
  const log = path.join(root, `${id}.jsonl`);
  const event = (type, data = {}) =>
    appendFileSync(
      log,
      `${JSON.stringify({ type, id, pid: process.pid, time: new Date().toISOString(), ...data })}\n`,
    );
  const syncPush = () => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        git(dir, ["push", "origin", "main"]);
        event("push_succeeded", { attempt });
        return;
      } catch {
        event("push_rejected", { attempt });
        git(dir, ["pull", "--rebase", "origin", "main"]);
        event("rebase_succeeded", { attempt });
      }
    }
    throw new Error("PUSH_RETRY_BUDGET_EXHAUSTED");
  };
  event("process_started", { mode });
  if (mode !== "resume") {
    mkdirSync(path.join(dir, "current_tasks"), { recursive: true });
    writeFileSync(
      path.join(dir, "current_tasks", `${id}.json`),
      JSON.stringify({
        id,
        owner: id,
        status: "claimed",
        next: "implement_and_test",
      }),
    );
    git(dir, ["add", "."]);
    git(dir, ["commit", "-m", `Claim ${id}`]);
    writeFileSync(path.join(root, `${id}.ready`), "ready");
    const deadline = Date.now() + 10000;
    while (
      !ids.every((other) => existsSync(path.join(root, `${other}.ready`)))
    ) {
      if (Date.now() > deadline) throw new Error("CLAIM_BARRIER_TIMEOUT");
      await sleep(10);
    }
    syncPush();
    event("task_claimed");
    if (mode === "pause") {
      writeFileSync(path.join(root, "restart.ready"), "claimed");
      await new Promise(() => setInterval(() => {}, 1000));
    }
  } else {
    git(dir, ["pull", "--rebase", "origin", "main"]);
    const claim = JSON.parse(
      readFileSync(path.join(dir, "current_tasks", `${id}.json`), "utf8"),
    );
    assert.equal(claim.next, "implement_and_test");
    assert.match(git(dir, ["log", "--format=%s"]), new RegExp(`Claim ${id}`));
    event("recovered_from_git_and_task_file", { claim });
  }
  mkdirSync(path.join(dir, "src"), { recursive: true });
  writeFileSync(path.join(dir, "src", `${id}.mjs`), sources[id]);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import assert from 'node:assert/strict'; const module = await import(${JSON.stringify(`file://${path.join(dir, "src", `${id}.mjs`)}`)}); ${unitChecks[id]}`,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  mkdirSync(path.join(dir, "progress"), { recursive: true });
  writeFileSync(
    path.join(dir, "progress", `${id}.json`),
    JSON.stringify({ id, status: "unit_verified", completed: true }),
  );
  git(dir, ["rm", `current_tasks/${id}.json`]);
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", `Implement and verify ${id}`]);
  syncPush();
  event("task_completed");
}

function launch(root, id, mode) {
  const child = spawn(process.execPath, [self, "worker", root, id, mode], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (value) => {
    output += value;
  });
  child.stderr.on("data", (value) => {
    output += value;
  });
  return {
    child,
    done: new Promise((resolve) =>
      child.on("exit", (code, signal) =>
        resolve({ id, mode, code, signal, output }),
      ),
    ),
  };
}

async function run(outputDir, runId, groupId, phase) {
  const start = performance.now();
  const root = mkdtempSync(path.join(tmpdir(), "loom-parallel-"));
  const remote = path.join(root, "upstream.git");
  mkdirSync(outputDir, { recursive: true });
  git(root, ["init", "--bare", "--initial-branch=main", remote]);
  git(root, ["clone", remote, "seed"]);
  const seed = path.join(root, "seed");
  writeFileSync(
    path.join(seed, "requirements.json"),
    JSON.stringify({
      modules: ids,
      integration:
        "Trim nonempty lines, parse name/finite-number pairs, and aggregate record count and total",
      prohibited: "No requirement or external test changes",
    }),
  );
  git(seed, ["add", "."]);
  git(seed, ["commit", "-m", "Initialize fixed module requirements"]);
  git(seed, ["push", "origin", "main"]);
  for (const id of ids) git(root, ["clone", remote, id]);
  const initialSha = git(seed, ["rev-parse", "HEAD"]);
  const jobs = ids.map((id) =>
    launch(root, id, id === "summarize" ? "pause" : "normal"),
  );
  const deadline = Date.now() + 20000;
  while (!existsSync(path.join(root, "restart.ready"))) {
    if (Date.now() > deadline) {
      for (const job of jobs) job.child.kill("SIGKILL");
      throw new Error("RESTART_BOUNDARY_TIMEOUT");
    }
    await sleep(10);
  }
  jobs[2].child.kill("SIGTERM");
  const interrupted = await jobs[2].done;
  assert.equal(interrupted.signal, "SIGTERM");
  const resumed = launch(root, "summarize", "resume");
  const completed = await Promise.all([
    jobs[0].done,
    jobs[1].done,
    resumed.done,
  ]);
  for (const job of completed) assert.equal(job.code, 0, job.output);
  git(seed, ["pull", "--ff-only", "origin", "main"]);
  const evaluation = `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { trim } from './src/trim.mjs';\nimport { parse } from './src/parse.mjs';\nimport { summarize } from './src/summarize.mjs';\nconst process = value => summarize(trim(value).map(parse));\ntest('integrated rows and total',()=>assert.deepEqual(process(' north,20 \\n\\n south,-5\\r\\n west,7 '),{count:3,total:22}));\ntest('empty input',()=>assert.deepEqual(process(' \\n '),{count:0,total:0}));\ntest('reject invalid amount',()=>assert.throws(()=>process('north,no')));\ntest('reject extra fields',()=>assert.throws(()=>process('north,2,3')));\ntest('reject missing amount',()=>assert.throws(()=>process('north,')));\ntest('zero remains a valid amount',()=>assert.deepEqual(process('north,0'),{count:1,total:0}));\n`;
  writeFileSync(path.join(seed, "external-evaluation.test.mjs"), evaluation);
  let evaluationOutput;
  let independentSuccess;
  try {
    evaluationOutput = execFileSync(
      process.execPath,
      ["--test", "--test-reporter=tap", "external-evaluation.test.mjs"],
      { cwd: seed, encoding: "utf8", timeout: 15000 },
    );
    independentSuccess = true;
  } catch (error) {
    evaluationOutput = String(error.stdout || error.message);
    independentSuccess = false;
  }
  const events = ids
    .flatMap((id) =>
      readFileSync(path.join(root, `${id}.jsonl`), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    )
    .sort((a, b) => a.time.localeCompare(b.time));
  const history = git(seed, ["log", "--reverse", "--format=%H %s"]);
  const eventsPath = path.join(outputDir, `${runId}.jsonl`);
  const testPath = path.join(outputDir, `${runId}.tap`);
  const historyPath = path.join(outputDir, `${runId}.git-log.txt`);
  writeFileSync(
    eventsPath,
    events.map((event) => JSON.stringify(event)).join("\n") + "\n",
  );
  writeFileSync(testPath, evaluationOutput);
  writeFileSync(historyPath, history + "\n");
  const artifactDirectory = path.join(outputDir, `${runId}.artifact`);
  mkdirSync(artifactDirectory, { recursive: true });
  for (const item of [
    "src",
    "progress",
    "requirements.json",
    "external-evaluation.test.mjs",
  ])
    cpSync(path.join(seed, item), path.join(artifactDirectory, item), {
      recursive: true,
    });
  const result = {
    caseId: "parallel-agents",
    groupId,
    runId,
    phase,
    evidenceLevel: "deterministic_git_coordination",
    model: null,
    configuration: {
      workerCount: 3,
      modelCalls: 0,
      retryBudgetPerPush: 8,
      isolation: "independent git clones; same host filesystem; not containers",
      interruption:
        "SIGTERM after persisted claim; fresh worker process resumes",
    },
    tokenUsage: { inputTokens: 0, outputTokens: 0 },
    executionTimeMs: performance.now() - start,
    toolCalls: null,
    toolCallsNote:
      "The script invokes local Git and Node; per-command counts were not instrumented.",
    runtimeReportedSuccess: completed.every((job) => job.code === 0),
    internalAcceptanceResult: {
      passed: 3,
      total: 3,
      kind: "module smoke checks",
    },
    independentEvaluationResult: {
      success: independentSuccess,
      passed: independentSuccess ? 6 : null,
      total: 6,
      kind: "external integration tests",
    },
    failureReason: independentSuccess ? null : "EXTERNAL_EVALUATION_FAILED",
    humanIntervention: 0,
    cost: {
      modelUsd: 0,
      totalUsd: null,
      note: "No model calls; host compute and authoring costs not monetized.",
    },
    pushRejections: events.filter((event) => event.type === "push_rejected")
      .length,
    rebaseRetries: events.filter((event) => event.type === "rebase_succeeded")
      .length,
    recoverySuccess: events.some(
      (event) => event.type === "recovered_from_git_and_task_file",
    ),
    recoveryIsAgentContextRecovery: false,
    initialGitSha: initialSha,
    finalGitSha: git(seed, ["rev-parse", "HEAD"]),
    artifacts: {
      workDirectory: root,
      artifactDirectory,
      events: eventsPath,
      evaluation: testPath,
      history: historyPath,
    },
  };
  writeFileSync(
    path.join(outputDir, `${runId}.result.json`),
    JSON.stringify(result, null, 2) + "\n",
  );
  process.stdout.write(JSON.stringify(result) + "\n");
}

if (process.argv[2] === "worker")
  await worker(process.argv[3], process.argv[4], process.argv[5]);
else {
  const [outputDir, runId = "parallel-smoke", groupId = "A", phase = "smoke"] =
    process.argv.slice(2);
  if (!outputDir)
    throw new Error("Usage: node run.mjs OUTPUT_DIR RUN_ID GROUP_ID PHASE");
  await run(path.resolve(outputDir), runId, groupId, phase);
}
