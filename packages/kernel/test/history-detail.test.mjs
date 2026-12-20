import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireKernel, observeRun } from "@intloom/kernel/client";
import { applicationOperations } from "../dist/operations.js";
import { fixture, prepared } from "./fixtures/data.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { runtimeFixture } from "./fixtures/runtime.mjs";

test("Run-scoped History on both sides of a restart and explicit Workflow continuation", async (t) => {
  const { dataDir, root } = await fixture(t);
  const directory = await prepared(root);
  const manifest = join(directory, "loom.json");
  const declaration = JSON.parse(await readFile(manifest, "utf8"));
  declaration.entry.kind = "workflow";
  await writeFile(manifest, JSON.stringify(declaration));
  const first = randomUUID();
  const second = randomUUID();
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  await writeFile(
    join(directory, "main.js"),
    `
    import { createHash } from "node:crypto";
    export default {kind:"workflow",steps:[{name:"format",exec:{kind:"code",async fn(_, c) {
      const attempt = (await c.storage.get("attempt") ?? 0) + 1;
      const value = createHash("sha256").update(process.env.FORMAT_KEY ?? "").digest("hex");
      if (value !== (attempt === 1 ? "${digest(first)}" : "${digest(second)}") ||
          (attempt === 2 && process.env.EMPTY !== "")) throw Error("Invalid worker environment");
      await c.storage.set("attempt",attempt);
      return attempt;
    }}, output:{transform(value) {
      if (value === 1) throw Error("Formatting failed");
      return {data:"formatted"};
    }}}]};
  `,
  );
  await seal(directory);
  async function checkDisk() {
    const files = (await readdir(dataDir, { recursive: true })).filter((name) =>
      /\.sqlite(?:-wal)?$/.test(name),
    );
    assert.ok(files.includes("system.sqlite"));
    for (const file of files) {
      const bytes = await readFile(join(dataDir, file));
      assert.ok(!bytes.includes(first) && !bytes.includes(second), file);
    }
  }
  let client = await acquireKernel({ dataDir });
  async function outcome(run) {
    for await (const { state } of observeRun(client, run.runId, {
      signal: AbortSignal.timeout(15000),
    })) {
      if (state.status.kind === "ended") break;
    }
    return (await client.call("result", run)).outcome;
  }
  try {
    const preview = await client.call("loadLoom", { directory });
    assert.equal(preview.entryKind, "workflow");
    const input = { prompt: "private launch input" };
    const start = () =>
      client
        .call("startRun", {
          loom: preview.loom,
          input,
          env: { FORMAT_KEY: first },
        })
        .then(({ runId }) => ({ runId }));
    const run = await start();
    assert.equal((await outcome(run)).error.cause.message, "Formatting failed");
    await checkDisk();
    await client.call("stop", { force: false });
    client = await acquireKernel({ dataDir });
    const resume = () =>
      client.call("resume", { ...run, env: { FORMAT_KEY: second, EMPTY: "" } });
    const attempts = await Promise.allSettled([resume(), resume()]);
    assert.deepEqual(
      attempts
        .filter((item) => item.status === "fulfilled")
        .map((item) => item.value),
      [run],
    );
    assert.equal((await outcome(run)).value, "formatted");
    const { entries } = await client.call("history", run);
    const detail = (selector) =>
      client.call("historyDetail", { ...run, ...selector });
    const created = entries.find((e) => e.type === "created");
    const failure = entries.find(
      (e) => e.boundary === "step.output.transform" && e.status === "failed",
    );
    const old = (await detail({ historyId: failure.historyId })).entry;
    assert.equal(old.data.outcome.error.cause.message, "Formatting failed");
    assert.equal(old.attempt, failure.attempt);
    const creation = (await detail({ historyId: created.historyId })).entry
      .data;
    assert.deepEqual(creation.input, input);
    assert.equal(creation.workDirSource, "run");
    assert.equal(creation.displayName, preview.name);
    const exes = entries.filter(
      (e) => e.type === "exe" && e.action === "created",
    );
    const calls = await Promise.all(
      exes.map((e) => detail({ exeId: e.exeId })),
    );
    assert.deepEqual(
      calls.map((c) => c.execution.completion.value),
      [1, 2],
    );
    assert.ok(
      calls.every((c) => c.execution.completion.result.status === "succeeded"),
    );
    assert.doesNotMatch(
      JSON.stringify(entries),
      /Formatting failed|private launch input/,
    );
    for (const text of [
      "Formatting failed",
      "private launch input",
      first,
      second,
    ]) {
      assert.deepEqual(await client.call("runs", { text }), { entries: [] });
    }
    assert.equal(
      (await client.call("runs", { text: "formatted" })).entries[0].hits[0]
        .source,
      "result",
    );
    const other = await start();
    await outcome(other);
    await client.call("resume", other);
    assert.equal(
      (await outcome(other)).error.cause.message,
      "Invalid worker environment",
    );
    for (const selector of [
      { historyId: created.historyId },
      { exeId: exes[0].exeId },
      { historyId: Number.MAX_SAFE_INTEGER },
      { exeId: randomUUID() },
    ]) {
      assert.deepEqual(
        await client.call("historyDetail", { ...other, ...selector }),
        { status: "not-found" },
      );
    }
    await checkDisk();
  } finally {
    await client.call("stop", { force: true });
  }
  await checkDisk();
});

test("Execution detail preserves absent values, null, false and zero", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source:
      'export default {kind:"code", fn(input) { if(input.prompt) return JSON.parse(input.prompt) }};',
  });
  const { dispatch } = applicationOperations(kernel, () => {});
  for (const value of [undefined, null, false, 0]) {
    const { runId } = await start(
      value === undefined ? {} : { prompt: JSON.stringify(value) },
    );
    await kernel.waitRun(runId);
    const [{ exeId }] = (await kernel.listExes({ runId })).entries;
    const { execution } = await dispatch("historyDetail", { runId, exeId });
    assert.equal(execution.completion.value, value);
    assert.equal(
      Object.hasOwn(execution.completion, "value"),
      value !== undefined,
    );
    await assertHistoryRebuild(kernel, runId);
  }
});

test("Legacy authorizations stay private and unrelated chat and patch executions stay unavailable", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    inputSchema: true,
    source:
      'export const inputSchema=z.object({env:z.string()}); export default {kind:"code",fn(){}};',
    useWorkDir: true,
  });
  const input = { env: "business value" };
  const { runId } = await start(input);
  await kernel.waitRun(runId);
  const { dispatch } = applicationOperations(kernel, () => {});
  const { cursor } = await kernel.getRunState(runId);
  const entries = await kernel.listHistory(runId);
  const { historyId } = entries.find((e) => e.type === "created");
  const exe = (await kernel.listExes({ runId })).entries[0];
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  const marker = "legacy-secret";
  const auth = {
    kind: "authorization",
    id: randomUUID(),
    exeId: exe.exeId,
    status: "answered",
    createdAt: exe.createdAt,
    updatedAt: exe.createdAt,
    request: {
      kind: "command",
      command: marker,
      args: [marker],
      cwd: marker,
      env: { SECRET: marker },
    },
  };
  try {
    db.prepare(
      "UPDATE run_events SET record=json_set(record, '$.data.authorizations', json(?)) WHERE sequence=?",
    ).run(JSON.stringify([auth]), historyId);
    const append = db.prepare(
      "INSERT INTO run_events (run_id, record, material) VALUES (?, ?, ?)",
    );
    for (const request of [
      auth.request,
      { kind: "path", path: marker, operation: "write" },
    ]) {
      const { lastInsertRowid } = append.run(
        runId,
        JSON.stringify({
          runId,
          at: auth.createdAt,
          type: "authorization",
          data: { ...auth, request },
        }),
        JSON.stringify({ marker }),
      );
      const { entry } = await dispatch("historyDetail", {
        runId,
        historyId: lastInsertRowid,
      });
      assert.deepEqual(
        entry.data.request,
        request.kind === "path"
          ? { kind: "path", operation: "write" }
          : { kind: "command" },
      );
      assert.ok(!JSON.stringify(entry).includes(marker));
    }
    for (const mode of ["chat", "patch"]) {
      const exeId = randomUUID();
      const stored = { ...exe, exeId, mode, patchId: "PCH-0123" };
      if (mode === "chat") delete stored.runId;
      db.prepare(
        "INSERT INTO executions (execution_id,mode,run_id,loom_id,version,status,record) VALUES (?,?,?,?,?,?,?)",
      ).run(
        exeId,
        mode,
        stored.runId ?? null,
        exe.package.name,
        exe.package.version,
        "succeeded",
        JSON.stringify(stored),
      );
      assert.deepEqual(await dispatch("historyDetail", { runId, exeId }), {
        status: "not-found",
      });
    }
  } finally {
    db.close();
  }
  const { entry } = await dispatch("historyDetail", { runId, historyId });
  assert.deepEqual(entry.data.input, input);
  assert.equal(entry.data.workDirSource, "request");
  for (const key of [
    "owner",
    "tempDir",
    "authorizations",
    "workflow",
    "processes",
  ]) {
    assert.ok(!Object.hasOwn(entry.data, key));
  }
  const stream = kernel.subscribeRunState(runId, {
    cursor,
    signal: AbortSignal.timeout(5000),
  });
  const exposed = [
    entry,
    await dispatch("history", { runId }),
    await stream.next(),
    await stream.next(),
  ];
  await stream.return();
  assert.ok(!JSON.stringify(exposed).includes(marker));
  for (const text of [marker, input.env])
    assert.deepEqual(await dispatch("runs", { text }), { entries: [] });
});
