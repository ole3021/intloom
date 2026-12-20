import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { executeLoom } from "../executor-skill/scripts/execute.mjs";
import { evaluate } from "../evaluation/evaluate.mjs";
import { createContext } from "./context.mjs";
import { createReplay } from "./replay.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const caseId = "long-running-agents";
const caseRoot = resolve(root, "cases", caseId);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

async function childRun(groupId, phase, workDir, evidenceDir) {
  const input = { goal: "Build a tested incremental ledger module.", workDir };
  const replay = createReplay({ maxCalls: 6 });
  const context = createContext(workDir);
  const tracePath = resolve(evidenceDir, `${phase}-trace.jsonl`);
  let requests = 0;
  const invokeAgent = async (request) => {
    const { role, stage } = JSON.parse(request.prompt);
    requests++;
    await appendFile(
      tracePath,
      JSON.stringify({
        type: "requested",
        index: requests,
        role,
        stage,
        promptSha256: digest(request.prompt),
      }) + "\n",
    );
    if (phase === "initial" && requests === 3) {
      const marker = {
        role,
        stage,
        completedAdapterCalls: replay.counts.adapterCalls,
        progress: await readJson(resolve(workDir, "progress.json")),
      };
      await writeFile(
        resolve(evidenceDir, "paused-marker.json"),
        JSON.stringify(marker, null, 2) + "\n",
      );
      process.send({ type: "paused", marker });
      await new Promise(() => {
        setInterval(() => {}, 1000);
      });
    }
    const response = await replay.invoke(request);
    await appendFile(
      tracePath,
      JSON.stringify({ type: "completed", index: requests, role, stage }) +
        "\n",
    );
    return response;
  };
  let runtime;
  try {
    if (groupId === "D") {
      runtime = await executeLoom({
        directory: resolve(caseRoot, "loom/dist"),
        input,
        workDir,
        invokeAgent,
        maxAgentCalls: 6,
      });
    } else {
      const packageDir = resolve(
        caseRoot,
        groupId === "A" ? "harness" : "skill/scripts",
      );
      const source = resolve(
        packageDir,
        phase === "initial" ? "runner.mjs" : "resume.mjs",
      );
      const module = await import(pathToFileURL(source));
      const operation = phase === "initial" ? module.run : module.resume;
      const knowledgePath = resolve(
        caseRoot,
        groupId === "A" ? "knowledge.md" : "skill/references/knowledge.md",
      );
      runtime = {
        status: "succeeded",
        value: await operation({
          input,
          invokeAgent,
          context: context.context,
          knowledge: await readFile(knowledgePath, "utf8"),
        }),
      };
    }
  } catch (error) {
    runtime = {
      status: "failed",
      error: { name: error.name, message: error.message },
    };
  }
  await writeFile(
    resolve(evidenceDir, `${phase}-result.json`),
    JSON.stringify(
      {
        runtime,
        replayCounts: replay.counts,
        contextCounts: context.counts,
        requestedCalls: requests,
      },
      null,
      2,
    ) + "\n",
  );
  if (runtime.status !== "succeeded") process.exitCode = 1;
  if (process.connected) process.disconnect();
}

async function launch(groupId, phase, workDir, evidenceDir) {
  const started = performance.now();
  const child = spawn(
    process.execPath,
    [scriptPath, "--child", groupId, phase, workDir, evidenceDir],
    {
      cwd: workDir,
      env: {
        PATH: process.env.PATH ?? "",
        ...(process.env.TMPDIR && { TMPDIR: process.env.TMPDIR }),
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  let stdout = "";
  let stderr = "";
  let killRequested = false;
  let pauseMessage;
  let timedOut = false;
  let launchError;
  child.stdout.on("data", (chunk) => {
    stdout = (stdout + chunk).slice(0, 128_000);
  });
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(0, 128_000);
  });
  child.on("error", (error) => {
    launchError = error.message;
  });
  child.on("message", (message) => {
    if (phase === "initial" && message.type === "paused") {
      pauseMessage = message.marker;
      killRequested = child.kill("SIGKILL");
    }
  });
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, 20_000);
  const [exitCode, signal] = await new Promise((done) =>
    child.on("close", (...exit) => done(exit)),
  );
  clearTimeout(timer);
  await writeFile(resolve(evidenceDir, `${phase}-stdout.log`), stdout);
  await writeFile(resolve(evidenceDir, `${phase}-stderr.log`), stderr);
  return {
    pid: child.pid,
    exitCode,
    signal,
    exitObserved: true,
    killRequested,
    timedOut,
    pauseMessage,
    launchError,
    durationMs: performance.now() - started,
  };
}

async function runExperiment() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const runRoot = resolve(root, "logs", `recovery-external-${stamp}`);
  await mkdir(runRoot, { recursive: true });
  const records = [];
  for (const groupId of ["A", "B", "D"]) {
    const evidenceDir = resolve(runRoot, groupId);
    const workDir = resolve(evidenceDir, "work");
    await mkdir(workDir, { recursive: true });
    const initial = await launch(groupId, "initial", workDir, evidenceDir);
    const record = {
      caseId,
      groupId,
      mode: "deterministic-real-process-crash",
      model: null,
      modelCalls: 0,
      inputTokens: null,
      outputTokens: null,
      monetaryCostUsd: 0,
      initial,
      evidenceDir: evidenceDir.slice(root.length + 1),
      workDir,
      recoveryMode:
        groupId === "D"
          ? "restart-from-entry"
          : "custom-checkpoint-continuation",
    };
    try {
      if (
        !initial.killRequested ||
        initial.signal !== "SIGKILL" ||
        initial.timedOut ||
        initial.pauseMessage?.stage !== 2
      ) {
        throw new Error(
          "Crash injection did not reach the intended post-stage-1 boundary",
        );
      }
      const progress = await readJson(resolve(workDir, "progress.json"));
      const firstStageHash = digest(
        await readFile(resolve(workDir, "stage-1.mjs")),
      );
      record.beforeRecovery = { progress, firstStageHash };
      record.recoveryProcess = await launch(
        groupId,
        "recovery",
        workDir,
        evidenceDir,
      );
      record.recoveryResult = await readJson(
        resolve(evidenceDir, "recovery-result.json"),
      );
      const trace = (
        await readFile(resolve(evidenceDir, "recovery-trace.jsonl"), "utf8")
      )
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      record.completedAfterRecovery = trace
        .filter((item) => item.type === "completed")
        .map(({ role, stage }) => ({ role, stage }));
      record.repeatedInitializer = record.completedAfterRecovery.some(
        (item) => item.role === "initializer",
      );
      record.repeatedCompletedCodingStage = record.completedAfterRecovery.some(
        (item) => item.role === "coding" && item.stage === 1,
      );
      record.firstStageBytesUnchanged =
        digest(await readFile(resolve(workDir, "stage-1.mjs"))) ===
        firstStageHash;
      record.persistentProgress = await readJson(
        resolve(workDir, "progress.json"),
      );
      record.independentEvaluation = await evaluate({
        caseId,
        workDir,
        input: { goal: "Build a tested incremental ledger module.", workDir },
      });
      record.runtimeReportedSuccess =
        record.recoveryResult.runtime.status === "succeeded";
      record.verifiedRecoveryOutcome =
        record.independentEvaluation.passed &&
        record.recoveryProcess.exitCode === 0;
      record.sameProcess = initial.pid === record.recoveryProcess.pid;
      record.continuationWithoutRepeatedCompletedAgentStage =
        record.verifiedRecoveryOutcome &&
        !record.repeatedCompletedCodingStage &&
        !record.repeatedInitializer;
      record.limitations =
        groupId === "D"
          ? [
              "Fresh execution redoes initializer and coding stage 1; this is not durable Workflow continuation",
              "Deterministic outputs preserve first-stage bytes even when work is repeated",
            ]
          : [
              "Recovery is an added case-specific script, not native Skill execution semantics",
              "The completed stage is deterministically revalidated; its model invocation is not repeated",
              "The fixed feature plan is reconstructed from the packaged contract, not from in-memory Agent state",
            ];
    } catch (error) {
      record.failure = { name: error.name, message: error.message };
      record.verifiedRecoveryOutcome = false;
    }
    records.push(record);
    await writeFile(
      resolve(root, "results/external-recovery.json"),
      JSON.stringify(
        {
          baselineCommit: "2919f13e0de843e2c036c3068b5b6e7e2bd01e40",
          command:
            "node experiments/loom-vs-skill/scripts/recovery-external.mjs",
          nodeVersion: process.version,
          records,
          scope:
            "One real SIGKILL plus one fresh process per group; deterministic adapter, not statistical live-agent recovery evidence",
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      JSON.stringify({
        groupId,
        initialSignal: initial.signal,
        verified: record.verifiedRecoveryOutcome,
        repeatedInitializer: record.repeatedInitializer,
        repeatedCompletedCodingStage: record.repeatedCompletedCodingStage,
        failure: record.failure,
      }),
    );
  }
  if (records.some((record) => !record.verifiedRecoveryOutcome))
    process.exitCode = 1;
}

if (process.argv[2] === "--child") await childRun(...process.argv.slice(3));
else await runExperiment();
