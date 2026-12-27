import { seal } from "../../../../packages/kernel/test/fixtures/seal.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  rm,
  writeFile,
  readFile,
  realpath,
  rename,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { acquireKernel, probeKernel } from "@intloom/kernel/client";
import {
  prepareWorkspace,
  workspaceApi,
  SubmissionUnknownError,
  type WorkspaceApi,
} from "../../src/operations/workspace.ts";

async function setup(t: TestContext) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-workspace-test-")),
  );
  const dataDir = join(root, "data");
  const directory = join(root, "build");
  const pkg = { name: "@fixture/bridge", version: "1.0.0" };
  t.after(async () => {
    try {
      await (await probeKernel({ dataDir }))?.call("stop", { force: true });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  await mkdir(directory);
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({ ...pkg, type: "module", loom: "./loom.json" }),
  );
  await writeFile(
    join(directory, "loom.json"),
    JSON.stringify({
      loomProtocol: "0.8",
      package: pkg,
      name: "Workspace Bridge",
      entry: { kind: "code", module: "main.js", export: "default" },
      skills: [],
      resources: [],
    }),
  );
  await writeFile(
    join(directory, "main.js"),
    `export default {kind:"code", async fn(input, c){
   const answer=await c.user.ask({mode:"confirm",question:"Proceed?",allowDefer:true});
   if(answer.value)await c.fs.write({deliver:true,path:"report.txt",content:input.prompt});
   return answer.value;
 }};`,
  );
  await seal(directory);
  const bin = fileURLToPath(new URL("../../dist/bin.js", import.meta.url));
  async function command(...argv: string[]) {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [bin, ...argv, "--json", "--data-dir", dataDir],
      { timeout: 15000, env: { ...process.env, INTLOOM_CLI_LANG: "en" } },
    );
    return JSON.parse(stdout);
  }
  return { root, directory, dataDir, command };
}

async function pending(api: WorkspaceApi, id: string) {
  for await (const view of api.watch(id, AbortSignal.timeout(15000))) {
    const question = view.state.questions[0];
    if (question) return question.questionId;
  }
  throw Error("Expected a pending question");
}

test("status reuses the connected client, detects shutdown and discovers a replacement without starting it", async (t) => {
  const { dataDir } = await setup(t);
  const initial = await acquireKernel({ dataDir });
  const requests: unknown[] = [];
  const api = workspaceApi({
    ...initial,
    call(operation, input, signal) {
      requests.push([operation, input]);
      return initial.call(operation, input, signal);
    },
  });
  for (let i = 0; i < 2; i++) {
    const status = await api.service("status");
    assert.equal(status.info, initial.info);
    assert.deepEqual(status.active, []);
  }
  assert.deepEqual(requests, [
    ["runs", { active: true, order: "desc" }],
    ["runs", { active: true, order: "desc" }],
  ]);

  await initial.call("stop", { force: false });
  assert.deepEqual(await api.service("status"), { active: [] });
  assert.deepEqual(await api.service("status"), { active: [] });
  assert.equal(requests.length, 3);
  assert.equal(await probeKernel({ dataDir }), undefined);
  const replacement = await acquireKernel({ dataDir });
  const info = (await api.service("status")).info;
  assert.equal(info?.instanceId, replacement.info.instanceId);
  assert.equal((await api.service("status")).info, info);
  await assert.rejects(api.service("restart", true, initial.info.instanceId));
  assert.equal(
    (await probeKernel({ dataDir }))?.info.instanceId,
    replacement.info.instanceId,
  );
  await api.service("stop", false, replacement.info.instanceId);
  assert.deepEqual(await api.service("status"), { active: [] });
  assert.equal(await probeKernel({ dataDir }), undefined);
});

test("status never hides a non-connection error by switching clients", async (t) => {
  const { dataDir } = await setup(t);
  const client = await acquireKernel({ dataDir });
  const failure = new Error("active runs unavailable");
  const api = workspaceApi({
    ...client,
    async call() {
      throw failure;
    },
  });
  await assert.rejects(api.service("status"), failure);
  await assert.rejects(api.listRuns(), failure);
});

test("command submits, workspace defers and answers, command verifies the receipt and file", async (t) => {
  const { directory, dataDir, command, root } = await setup(t);
  const { runId } = await command(
    "run",
    "--detach",
    directory,
    "--work-dir",
    root,
    "--prompt",
    "work",
  );
  const client = await acquireKernel({ dataDir });
  const opened: string[] = [];
  const api = workspaceApi(client, async (path) => {
    opened.push(path);
  });
  const id = await pending(api, runId);
  const { entries: rows } = await api.listRuns("Proceed");
  assert.equal(rows[0]?.hits?.[0]?.source, "question");
  assert.equal(rows[0]?.state?.questions[0]?.questionId, id);
  assert.equal(
    (await api.answer(id, { status: "deferred" })).status,
    "pending",
  );
  assert.equal((await api.question(id)).status, "found");
  const service = await api.service("stop");
  assert.equal(service.confirmationRequired, true);
  assert.equal(service.active[0]?.runId, runId);
  await assert.rejects(api.service("stop", true, "another-instance"));
  assert.equal(
    (await api.service("status")).info?.instanceId,
    client.info.instanceId,
  );
  const stream = api.watch(runId, AbortSignal.timeout(15000));
  for await (const view of stream) {
    if (view.state.questions[0]?.status === "deferred") {
      assert.equal(
        (await api.answer(id, { status: "answered", value: true })).status,
        "accepted",
      );
      break;
    }
  }
  let done = false;
  for await (const view of api.watch(runId, AbortSignal.timeout(15000))) {
    if (!view.outcome) continue;
    done = true;
    assert.equal(view.outcome.value, true);
    assert.equal(
      new Set(view.history.map((e) => e.historyId)).size,
      view.history.length,
    );
    assert.equal(view.history.filter((e) => e.type === "created").length, 1);
    assert.ok(
      view.history.some((e) => e.type === "answer" && e.status === "accepted"),
    );
    assert.deepEqual(
      view.outcome,
      (await command("result", runId)).result.outcome,
    );
  }
  assert.ok(done);
  const path = join(root, "report.txt");
  assert.equal(await readFile(path, "utf8"), "work");
  assert.equal((await api.locateFile(runId, path)).status, "available");
  await api.openFile(runId, path);
  await rename(path, `${path}.moved`);
  await assert.rejects(api.openFile(runId, path));
  assert.deepEqual(opened, [path]);
  await api.service("stop");
  await assert.rejects(api.listRuns());
  assert.equal(await probeKernel({ dataDir }), undefined);
});

test("workspace starts a selected build, script answers, history includes the original binding", async (t) => {
  const { command, directory, dataDir } = await setup(t);
  const { api, initialLoom } = await prepareWorkspace({
    target: directory,
    dataDir,
  });
  assert.ok(initialLoom);
  assert.deepEqual(await api.listRuns(), { entries: [], issues: [] });
  const { runId } = await api.startRun(initialLoom, {
    input: { prompt: "Task" },
    envNames: [],
  });
  const id = await pending(api, runId);
  const commandRead = await command("answer", id, "/false");
  assert.equal(commandRead.runId, runId);
  assert.equal(commandRead.questionId, id);
  let found = false;
  for await (const view of api.watch(runId, AbortSignal.timeout(15000))) {
    if (!view.outcome) continue;
    assert.equal(view.outcome.value, false);
    const creation = view.history.find((entry) => entry.type === "created");
    assert.ok(creation);
    const detail = await api.historyDetail({
      runId,
      historyId: creation.historyId,
    });
    assert.ok(
      detail.status === "found" &&
        "entry" in detail &&
        detail.entry.type === "created",
    );
    assert.equal(detail.entry.data.displayName, "Workspace Bridge");
    assert.equal(detail.entry.data.workDirSource, "run");
    found = true;
  }
  assert.ok(found);
  const { entries: rows } = await api.listRuns(id);
  assert.equal(rows[0]?.hits?.[0]?.source, "receipt");
  const old = (await api.service("status")).info;
  const restarted = (await api.service("restart", false, old?.instanceId)).info;
  assert.notEqual(old?.instanceId, restarted?.instanceId);
  assert.equal((await api.result(runId)).status, "ready");
});

test("pause, uninstall, restart and resume the original question Step across both clients", async (t) => {
  const { command, directory, dataDir, root } = await setup(t);
  const pkg = { name: "@fixture/bridge", version: "1.0.0" };
  const modules = join(root, "modules");
  await writeFile(
    join(directory, "loom.json"),
    JSON.stringify({
      loomProtocol: "0.8",
      package: pkg,
      name: "Handoff",
      entry: { kind: "workflow", module: "main.js", export: "default" },
    }),
  );
  await writeFile(
    join(directory, "main.js"),
    `import {workflow,ask,code,loomInputSchema} from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk"))};
    import {z} from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk/zod"))};
    export default workflow({inputSchema:loomInputSchema,outputSchema:z.null()})
      .step("approval",ask({mode:"confirm",question:"Proceed?"}))
      .step("finish",code({fn:()=>{throw new Error("business failure")}})).build();`,
  );
  await seal(directory);
  await mkdir(join(modules, "@fixture"), { recursive: true });
  await rename(directory, join(modules, pkg.name));
  const api = workspaceApi(
    await acquireKernel({ dataDir, globalModulesDir: modules }),
  );
  const imported = await api.installLoom({ name: pkg.name, fromGlobal: true });
  assert.ok(imported.default);
  const exact = `${pkg.name}@${pkg.version}`;
  const { initialLoom } = await prepareWorkspace({ target: exact, dataDir });
  assert.equal(initialLoom?.loom.source, "managed");
  const { runId } = await command("run", "--detach", "--package", exact);
  const id = await pending(api, runId);
  assert.deepEqual((await command("pause", runId)).result, { runId });
  const { snapshot } = (await command("state", runId)).result;
  assert.equal(snapshot.state.phase, "paused");
  assert.equal(snapshot.state.status.kind, "open");
  assert.equal(snapshot.state.pause.type, "user");
  assert.equal(
    (await command("runs", "--phase", "paused")).result.entries[0].runId,
    runId,
  );
  assert.deepEqual((await command("runs", "--active")).result.entries, []);
  await api.removeLoom(pkg);
  await rm(join(modules, pkg.name), { recursive: true });
  assert.deepEqual(await api.listInstallations(), []);
  await api.service("stop");
  await api.service("start");
  assert.deepEqual(await api.resume(runId, []), { runId });
  assert.equal(await pending(api, runId), id);
  await api.pause(runId);
  assert.deepEqual((await command("resume", runId)).result, { runId });
  assert.equal(
    (await command("answer", id, "--yes")).result.status,
    "accepted",
  );
  let failed = false;
  for await (const view of api.watch(runId, AbortSignal.timeout(15000))) {
    if (!view.outcome) continue;
    assert.equal(view.outcome.status.reason, "failed");
    failed = true;
  }
  assert.ok(failed);
  assert.deepEqual((await command("abandon", runId, "--confirm")).result, {
    runId,
  });
  assert.ok(
    (await command("state", runId)).result.snapshot.state.resumeAbandonedAt,
  );
  assert.deepEqual(await api.abandon(runId), { runId });
  await assert.rejects(api.resume(runId, []));
  assert.equal((await api.result(runId)).status, "ready");
});

test("a lost submission receipt never replays a write", async (t) => {
  const { directory, dataDir } = await setup(t);
  const client = await acquireKernel({ dataDir });
  const loaded = await client.call("resolveLoom", { directory });
  let writes = 0;
  const api = workspaceApi({
    ...client,
    async call() {
      writes++;
      throw new TypeError("connection lost");
    },
  });
  await assert.rejects(
    api.startRun(loaded, { input: {}, envNames: [] }),
    SubmissionUnknownError,
  );
  assert.equal(writes, 1);
  assert.deepEqual(await api.listRuns(), { entries: [], issues: [] });
  assert.equal(writes, 1);
});

test("a normal stream end before completion exposes a stale view until rediscovery", async (t) => {
  const { command, dataDir, directory } = await setup(t);
  const { runId } = await command(
    "run",
    "--detach",
    directory,
    "--prompt",
    "EOF",
  );
  const client = await acquireKernel({ dataDir });
  await pending(workspaceApi(client), runId);
  const api = workspaceApi({
    ...client,
    async *subscribeRunState() {
      yield* [];
    },
  });
  const stream = api
    .watch(runId, AbortSignal.timeout(15000))
    [Symbol.asyncIterator]();
  try {
    const initial = await stream.next();
    assert.ok(!initial.done && !initial.value.disconnected);
    const stale = await stream.next();
    assert.ok(!stale.done && stale.value.disconnected);
    assert.equal(stale.value.state, initial.value.state);
    const fresh = await stream.next();
    assert.ok(!fresh.done && !fresh.value.disconnected);
    assert.equal(fresh.value.state.runId, runId);
    assert.notEqual((await api.service("status")).info, client.info);
  } finally {
    await stream.return?.();
  }
});

test("watch merges history-only events once, reloads gaps and reconnects reads", async (t) => {
  const { command, dataDir, directory } = await setup(t);
  const { runId } = await command(
    "run",
    "--detach",
    directory,
    "--prompt",
    "history",
  );
  const client = await acquireKernel({ dataDir });
  const id = await pending(workspaceApi(client), runId);
  let attempts = 0;
  const api = workspaceApi({
    ...client,
    async *subscribeRunState() {
      if (++attempts > 1) throw new TypeError("connection interrupted");
      await client.call("answer", {
        questionId: id,
        answer: { status: "deferred" },
      });
      const history = await client.call("history", { runId });
      assert.equal(history.status, "found");
      const entry = history.entries.at(-1);
      assert.ok(entry);
      yield { entry, cursor: "history-only" };
      yield { entry, cursor: "history-only" };
      yield {
        cursor: "gap",
        entry,
        updateState: {
          runId,
          revision: Number.MAX_SAFE_INTEGER,
          previousCursor: "gap",
          cursor: "later",
          change: { set: {}, removed: [] },
        },
      };
    },
  });
  const stream = api
    .watch(runId, AbortSignal.timeout(15000))
    [Symbol.asyncIterator]();
  async function next() {
    const update = await stream.next();
    assert.ok(!update.done);
    return update.value;
  }
  const initial = await next();
  const added = await next();
  assert.equal(added.state, initial.state);
  assert.equal(added.history.length, initial.history.length + 1);
  assert.equal((await next()).state.questions[0]?.status, "deferred");
  assert.equal((await next()).disconnected, true);
  const reconnected = await next();
  assert.equal(reconnected.disconnected, undefined);
  assert.equal(reconnected.state.questions[0]?.questionId, id);
  assert.equal(attempts, 2);
  await command("answer", id, "--no");
  for (let update = await next(); ; update = await next()) {
    if (!update.outcome) continue;
    assert.equal(update.outcome.value, false);
    const ids = update.history.map((item) => item.historyId);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(
      update.history.filter((item) => item.type === "answer").length,
      2,
    );
    break;
  }
  assert.equal((await stream.next()).done, true);
});

test("list reports the first page, finds a later question and discards unrelated state", async (t) => {
  const { command, directory, dataDir } = await setup(t);
  const { runId } = await command(
    "run",
    "--detach",
    directory,
    "--prompt",
    "Pending",
  );
  const client = await acquireKernel({ dataDir });
  const questionId = await pending(workspaceApi(client), runId);
  const newer = await command(
    "run",
    "--detach",
    directory,
    "--prompt",
    "Newer",
  );
  await pending(workspaceApi(client), newer.runId);
  const progress: string[][] = [];
  const api = workspaceApi({
    ...client,
    call(operation, input, signal) {
      return client.call(
        operation,
        operation === "runs" ? { ...input, limit: 1 } : input,
        signal,
      );
    },
  });
  const { entries: rows } = await api.listRuns(
    undefined,
    undefined,
    (partial) => {
      progress.push(partial.entries.map((row) => row.runId));
    },
  );
  assert.deepEqual(progress, [[newer.runId]]);
  assert.deepEqual(
    rows.map((row) => row.runId),
    [newer.runId, runId],
  );
  const state = rows[1]?.state;
  assert.ok(state);
  assert.equal(state.questions[0]?.questionId, questionId);
  assert.ok(!("executions" in state || "recordedQuestions" in state));
  assert.ok(!("draft" in (state.questions[0] ?? {})));
});
