import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireKernel } from "@intloom/kernel/client";
import { fixture, prepared } from "./fixtures/data.mjs";
import { runtimeFixture } from "./fixtures/runtime.mjs";

test("each submission owns its input from the moment of the call", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    inputSchema: true,
    source: `export const inputSchema=z.object({qty:z.number()});export default {kind:'code',fn:x=>x.qty};`,
  });
  const input = { qty: 1 };
  const first = start(input);
  input.qty = 2;
  const second = start(input);
  input.qty = 3;
  const receipts = await Promise.all([first, second]);
  input.qty = 4;
  for (const [index, { runId }] of receipts.entries()) {
    await kernel.waitRun(runId);
    assert.deepEqual((await kernel.getRun(runId)).input, { qty: index + 1 });
  }
});

test("a shared directory notice and acceptance roll back together", async (t) => {
  const { root, workspace, kernel, dataDir, start } = await runtimeFixture(t, {
    useWorkDir: true,
  });
  const { runId } = await start();
  await kernel.waitRun(runId);
  const { loom } = await kernel.resolveLoom({
    directory: await prepared(root, "2.0.0", "@fixture/other"),
  });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec(`CREATE TRIGGER fail_shared BEFORE INSERT ON run_events
       WHEN json_extract(NEW.record,'$.type') = 'shared-work-dir' BEGIN SELECT RAISE(ABORT,'fault'); END`);
    await assert.rejects(
      kernel.startRun({ loom, input: {}, workDir: workspace }),
      /fault/,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM runs").get().count,
      1,
    );
  } finally {
    db.close();
  }
});

test("the client rejects lossy JSON values before HTTP serialization", async (t) => {
  const { dataDir, root } = await fixture(t);
  const client = await acquireKernel({ dataDir });
  try {
    const { loom } = await client.call("resolveLoom", {
      directory: await prepared(root),
    });
    for (const value of [NaN, Infinity, undefined, new Date(), 1n]) {
      await assert.rejects(
        client.call("startRun", { loom, input: { value } }),
        /JSON/,
      );
      await assert.rejects(
        client.call("answer", {
          questionId: randomUUID(),
          answer: { status: "answered", value },
        }),
        /JSON/,
      );
    }
    assert.equal((await client.call("runs", {})).entries.length, 0);
  } finally {
    await client.call("stop", { force: true });
  }
});

test("one durable receipt per request, including concurrent retries and restart", async (t) => {
  const { dataDir, root } = await fixture(t);
  const requestId = randomUUID();
  let client = await acquireKernel({ dataDir });
  try {
    const { loom } = await client.call("resolveLoom", {
      directory: await prepared(root),
    });
    const submit = () =>
      client.call("startRun", { loom, input: {}, requestId });
    const settled = await Promise.allSettled([submit(), submit()]);
    assert.equal(settled.filter((r) => r.status === "fulfilled").length, 1);
    const { runId } = settled.find((r) => r.status === "fulfilled").value;
    assert.deepEqual(
      settled.find((r) => r.status === "rejected").reason.details,
      { requestId, runId },
    );
    await client.call("stop", { force: true });
    client = await acquireKernel({ dataDir });
    assert.deepEqual(await client.call("receipt", { requestId }), {
      status: "found",
      requestId,
      runId,
    });
    assert.equal(
      (await client.call("receipt", { requestId: randomUUID() })).status,
      "not-found",
    );
    assert.equal((await client.call("runs", {})).entries.length, 1);
  } finally {
    await client.call("stop", { force: true });
  }
});
