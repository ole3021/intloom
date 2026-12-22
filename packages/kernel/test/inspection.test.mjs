import assert from "node:assert/strict";
import fs, { writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { openKernel } from "../dist/index.js";
import { Peer } from "../dist/executions/process/protocol.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";
import { fixture, prepared } from "./fixtures/data.mjs";
import { seal } from "./fixtures/seal.mjs";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
for (const [entryKind, source] of [
  ["code", 'export default {kind:"code", fn({prompt}) {return prompt}};'],
  ["agent", 'export default {kind:"agent", instructions:"Echo"};'],
  [
    "workflow",
    'export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps:[{name:"echo", component:{kind:"code", fn({prompt}) {return prompt}}}]};',
  ],
]) {
  test(`${entryKind} admissions preserve distinct Runs and never reuse a preview`, {
    timeout: 30_000,
  }, async (t) => {
    const { kernel, directory, start } = await runtimeFixture(t, {
      entryKind,
      source,
      agent: async ({ prompt, model }) => ({ text: prompt, facts: { model } }),
    });
    let workers = 0;
    const receive = Peer.prototype.receive;
    t.mock.method(Peer.prototype, "receive", function (message) {
      if (message.operation === "ready") workers++;
      return receive.call(this, message);
    });
    await Promise.all(
      Array.from({ length: 16 }, () => kernel.resolveLoom({ directory })),
    );
    assert.equal(workers, 0);
    const submissions = Promise.all(
      Array.from({ length: 16 }, (_, i) => start({ prompt: `request-${i}` })),
    );
    const runs = await submissions;
    assert.equal(new Set(runs.map(({ runId }) => runId)).size, 16);
    for (const [i, { runId }] of runs.entries()) {
      const result = await kernel.waitRun(runId);
      assert.equal(result.execution.status, "succeeded");
      const prompt = `request-${i}`;
      assert.deepEqual(
        result.value,
        entryKind === "agent" ? { data: prompt } : prompt,
      );
    }
    assert.equal(workers, 16);
  });
}
test("dependency contents and the sealed manifest determine the selected build", async (t) => {
  const { kernel, directory, loom, start } = await runtimeFixture(t, {
    source: `import {label} from "fixture-dependency";export default {kind:"code",fn:()=>label};`,
  });
  const first = await start();
  await writeFile(
    join(directory, "node_modules", "fixture-dependency", "index.js"),
    'export const label="new";',
  );
  await assert.rejects(start(), /changed/);
  const next = (await kernel.resolveLoom({ directory })).loom;
  assert.equal(next.buildId, loom.buildId);
  assert.notEqual(next.installationId, loom.installationId);
  const second = await kernel.startRun({ loom: next, input: {} });
  assert.equal((await kernel.waitRun(first.runId)).value, "1.0.0");
  assert.equal((await kernel.waitRun(second.runId)).value, "new");
  const file = join(directory, "loom.json");
  const manifest = JSON.parse(await fs.readFile(file));
  manifest.name = "unsealed change";
  await writeFile(file, JSON.stringify(manifest));
  await assert.rejects(kernel.resolveLoom({ directory }), { type: "load" });
  await fs.rm(join(directory, "main.js"));
  await assert.rejects(kernel.startRun({ loom: next, input: {} }), {
    type: "load",
  });
  assert.equal((await kernel.listRuns()).entries.length, 2);
});

test("a missing or unversioned inventory is never a request for dynamic inspection", async (t) => {
  const { kernel, directory } = await runtimeFixture(t);
  const file = join(directory, "loom.json");
  const manifest = JSON.parse(await fs.readFile(file));
  delete manifest.artifact;
  await writeFile(file, JSON.stringify(manifest));
  await assert.rejects(kernel.resolveLoom({ directory }), { type: "load" });
  await seal(directory);
  assert.equal((await kernel.resolveLoom({ directory })).entryKind, "code");
});

test("resume runs the pinned Workflow after the original is removed and refuses a damaged copy", async (t) => {
  const { kernel, directory, start, dataDir, loom } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[
    {name:"prepare",component:{kind:"code",fn: input=>input.prompt}},
    {name:"save",component:{kind:"code",fn(input){if(!process.env.RETRY)throw Error("retry");return input;}}}
    ]};`,
  });
  const [first, second] = await Promise.all([
    start({ prompt: "one" }),
    start({ prompt: "two" }),
  ]);
  for (const r of [first, second])
    assert.equal((await kernel.waitRun(r.runId)).execution.status, "failed");
  await fs.rm(directory, { recursive: true });
  const resume = kernel.resumeRun(first.runId, { env: { RETRY: "1" } });
  await assert.rejects(kernel.resumeRun(first.runId), { type: "validation" });
  await resume;
  assert.equal((await kernel.waitRun(first.runId)).value, "one");
  const pinned = join(
    dataDir,
    "builds",
    loom.installationId,
    "loom",
    "main.js",
  );
  await fs.chmod(pinned, 0o644);
  await writeFile(pinned, "throw Error('damaged')");
  await assert.rejects(kernel.resumeRun(second.runId), { type: "load" });
});

test("definition drift is rejected in the execution process before a business function runs", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[{name:process.env.DRIFT?"new":"old",component:{kind:"code",fn(){throw Error("business call");}}}]};`,
  });
  const { runId } = await start({}, { env: { DRIFT: "1" } });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.error.type, "load");
  assert.match(result.execution.error.message, /does not match/);
  assert.equal((await kernel.listExecutions({ runId })).entries.length, 0);
});

test("ordinary stop refuses a pending admission without blocking control or force stop", {
  timeout: 6000,
}, async (t) => {
  const { root, dataDir } = await fixture(t);
  const directory = await prepared(root);
  const kernel = await openKernel({ dataDir });
  t.after(() => kernel.close());
  const { loom } = await kernel.call("resolveLoom", { directory });
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const original = fs.realpath;
  const probe = t.mock.method(fs, "realpath", async (path, ...rest) => {
    if (path === loom.directory) {
      entered.resolve();
      await release.promise;
    }
    return original(path, ...rest);
  });
  syncBuiltinESMExports();
  t.after(() => {
    probe.mock.restore();
    syncBuiltinESMExports();
  });
  const requestId = randomUUID();
  const job = assert.rejects(
    kernel.call("startRun", { loom, input: {}, requestId }),
  );
  try {
    await entered.promise;
    assert.equal(
      (await kernel.call("stop", { force: false })).status,
      "confirmation-required",
    );
    assert.equal(
      (await kernel.call("receipt", { requestId })).status,
      "not-found",
    );
    const stopping = kernel.call("stop", { force: true });
    await assert.rejects(
      kernel.call("startRun", { loom, input: {} }),
      /stopping/,
    );
    release.resolve();
    await job;
    assert.equal((await stopping).status, "stopped");
  } finally {
    release.resolve();
  }
  const reopened = await openKernel({ dataDir });
  try {
    assert.equal((await reopened.call("runs", {})).entries.length, 0);
  } finally {
    await reopened.close();
  }
});

test("failed finalization can be retried without another execution", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    source: 'export default {kind:"code",fn(){return 42;}};',
  });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec(
      "CREATE TRIGGER blocked BEFORE UPDATE ON runs WHEN NEW.phase='finished' BEGIN SELECT RAISE(ABORT,'blocked');END",
    );
    const { runId } = await start();
    await assert.rejects(kernel.waitRun(runId), /blocked/);
    db.exec("DROP TRIGGER blocked");
    assert.equal((await kernel.retryFinalization(runId)).value, 42);
    assert.equal((await kernel.retryFinalization(runId)).value, 42);
    assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  } finally {
    db.close();
  }
});
