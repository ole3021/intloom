import { mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    built: { type: "string" },
    "work-dir": { type: "string" },
    "data-dir": { type: "string" },
    input: { type: "string" },
    "input-file": { type: "string" },
    "run-id": { type: "string" },
    "kernel-module": { type: "string" },
    "processes-stopped": { type: "boolean", default: false },
    env: { type: "string", multiple: true, default: [] },
  },
});
const mode = positionals[0];
if (positionals.length !== 1 || !["start", "resume", "settle"].includes(mode)) {
  throw new Error("Usage: kernel-driver.mjs start|resume|settle --work-dir DIR --data-dir DIR [--built DIR --input JSON|--input-file FILE] [--run-id ID --processes-stopped] [--env NAME]");
}
if (!values["work-dir"] || !values["data-dir"]) throw new Error("--work-dir and --data-dir are required");
if (mode === "start" && (!values.built || values["run-id"])) throw new Error("start requires --built and cannot take --run-id");
if (mode !== "start" && (!values["run-id"] || values.built || values.input || values["input-file"])) throw new Error("resume/settle requires --run-id and uses the original package and input");
if (values.input !== undefined && values["input-file"] !== undefined) throw new Error("Choose --input or --input-file");
const input = mode === "start" ? JSON.parse(values["input-file"] ? await readFile(resolve(values["input-file"]), "utf8") : values.input ?? "{}") : undefined;
const workDir = resolve(values["work-dir"]);
const dataDir = resolve(values["data-dir"]);
await mkdir(workDir, { recursive: true });
const canonicalWorkDir = await realpath(workDir);
const env = {};
for (const name of values.env) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || process.env[name] === undefined) throw new Error(`Unavailable environment variable: ${name}`);
  env[name] = process.env[name];
}
const begunAt = new Date().toISOString();
const started = performance.now();
const kernelModule = values["kernel-module"]
  ? pathToFileURL(resolve(values["kernel-module"])).href
  : new URL("../../../packages/kernel/dist/index.js", import.meta.url).href;
const { startServer } = await import(kernelModule);
const kernel = await startServer({ dataDir, env });
let runId = values["run-id"];
let stopProof;
let failure;
let timer;
let serial = Promise.resolve();
const snapshotPath = join(canonicalWorkDir, ".v2-kernel.json");

async function snapshot() {
  if (!runId) return;
  const record = await kernel.getRun(runId);
  const exes = [];
  let cursor;
  do {
    const page = await kernel.listExes({ runId, limit: 100, ...(cursor ? { cursor } : {}) });
    exes.push(...page.entries);
    cursor = page.nextCursor;
  } while (cursor);
  const summaries = await kernel.listHistory(runId);
  const history = await Promise.all(summaries.map(({ historyId }) => kernel.getHistoryEntry(historyId)));
  const outcome = await kernel.getRunOutcome(runId);
  const payload = {
    mode, driverPid: process.pid, begunAt, observedAt: new Date().toISOString(),
    elapsedMs: performance.now() - started, runId, dataDir, workDir: canonicalWorkDir, kernelModule,
    environmentNames: Object.keys(env), ...(stopProof ? { stopProof } : {}),
    record, exes, history, outcome, ...(failure ? { driverError: failure } : {}),
  };
  const temporary = `${snapshotPath}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`);
  await rename(temporary, snapshotPath);
}
function scheduleSnapshot() {
  serial = serial.then(snapshot);
  return serial;
}
try {
  if (mode === "start") {
    const { loom } = await kernel.loadLoom({ directory: resolve(values.built) });
    ({ runId } = await kernel.startRun({ loom, input, workDir: canonicalWorkDir }));
  } else {
    const record = await kernel.getRun(runId);
    if (!record) throw new Error(`Unknown Run: ${runId}`);
    if (record.workDir !== canonicalWorkDir) throw new Error("--work-dir must be the original canonical Run working directory");
    if (record.interruption) {
      if (!values["processes-stopped"]) throw new Error("Interrupted embedded Run requires --processes-stopped after the experiment controller independently stops all previous execution processes");
      const checked = [];
      for (const tracked of record.processes) {
        const probe = tracked.kind === "command" && process.platform !== "win32" ? -tracked.pid : tracked.pid;
        try {
          process.kill(probe, 0);
          throw new Error(`Previous ${tracked.kind} ${tracked.pid} is still present`);
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
        checked.push({ ...tracked, absent: true });
      }
      stopProof = { callerConfirmed: true, checkedRecordedProcesses: checked, checkedAt: new Date().toISOString() };
    }
    await scheduleSnapshot();
    if (mode === "settle") {
      await kernel.finalizeInterruptedRun(runId, { processesStopped: true });
    } else {
      await kernel.resumeRun(runId, { ...(record.interruption ? { processesStopped: true } : {}), env });
    }
  }
  await scheduleSnapshot();
  process.stdout.write(`${JSON.stringify({ event: "accepted", mode, runId, driverPid: process.pid, snapshotPath })}\n`);
  timer = setInterval(() => { void scheduleSnapshot().catch(() => {}); }, 500);
  if (mode !== "settle") await kernel.waitRun(runId);
  const read = await kernel.getRunOutcome(runId);
  process.exitCode = read.status === "ready" && read.outcome.status.reason === "completed" ? 0 : 1;
  process.stdout.write(`${JSON.stringify({ event: "finished", runId, outcome: read })}\n`);
} catch (error) {
  failure = { name: error.name, message: error.message, ...(error.type ? { type: error.type } : {}) };
  process.exitCode = 1;
  process.stderr.write(`${JSON.stringify({ event: "driver-error", runId, error: failure })}\n`);
} finally {
  clearInterval(timer);
  await serial.catch(() => {});
  try {
    await snapshot();
  } finally {
    await kernel.stop();
  }
}
