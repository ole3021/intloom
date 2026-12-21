import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { startServer } from "../dist/diagnostics.js";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { runtimeFixture } from "./fixtures/runtime.mjs";

const confirmed = { processesStopped: true };
const summary = { summary: { type: "markdown", path: "summary.md" } };

for (const scenario of [
  "changed",
  "removed",
  "empty",
  "unrecorded",
  "registered",
]) {
  test(`interrupted Code uses its original declaration: ${scenario}`, async (t) => {
    let server;
    t.after(() => server?.stop());
    const declared = scenario === "empty" ? {} : summary;
    const { kernel, directory, dataDir, start } = await runtimeFixture(t, {
      output: declared,
      source: `export default {kind:"code", async fn(_, ctx) {
        await ctx.fs.save({path:"summary.md",content:"original"});
        return false;
      }};`,
    });
    const db = new DatabaseSync(join(dataDir, "system.sqlite"));
    t.after(() => db.close());
    db.exec(`CREATE TRIGGER before_terminal BEFORE UPDATE ON runs WHEN NEW.phase='finished'
      BEGIN SELECT RAISE(FAIL,'terminal commit interrupted'); END`);
    const { runId } = await start();
    await assert.rejects(kernel.waitRun(runId), /terminal commit interrupted/);
    const original = await kernel.getRun(runId);
    assert.deepEqual(original.declaredOutputs, declared);
    await assertHistoryRebuild(kernel, runId);
    await kernel.stop();
    db.exec("DROP TRIGGER before_terminal");
    const manifestFile = join(directory, "loom.json");
    const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
    if (scenario === "unrecorded" || scenario === "registered") {
      const binding = { ...original.loom };
      if (scenario === "registered") {
        binding.source = "installed";
        binding.schemaVersion = manifest.schemaVersion = "0.5";
        delete manifest.artifact;
        db.exec(
          "CREATE TABLE installations (name TEXT, version TEXT, record TEXT, PRIMARY KEY(name,version)) STRICT",
        );
        db.prepare("INSERT INTO installations VALUES (?,?,?)").run(
          binding.name,
          binding.version,
          JSON.stringify({ directory, packagePath: ".", manifest }),
        );
      }
      db.prepare(
        "UPDATE runs SET record=json_set(json_remove(record,'$.declaredOutputs'),'$.loom',json(?)) WHERE run_id=?",
      ).run(JSON.stringify(binding), runId);
      db.prepare(
        "UPDATE run_events SET record=json_set(json_remove(record,'$.data.declaredOutputs'),'$.data.loom',json(?)) WHERE run_id=? AND json_extract(record,'$.type')='created'",
      ).run(JSON.stringify(binding), runId);
    }
    if (scenario === "changed" || scenario === "unrecorded")
      await writeFile(
        manifestFile,
        JSON.stringify({
          ...manifest,
          output: { summary: { type: "markdown", path: "revised.md" } },
        }),
      );
    else await rename(directory, `${directory}-moved`);

    server = await startServer({ dataDir });
    const snapshot = await server.getRunState(runId);
    assert.equal(snapshot.state.interruption.phase, "finalizing");
    assert.deepEqual(snapshot.state.status, { kind: "open" });
    assert.deepEqual(await server.getRunOutcome(runId), {
      status: "not-ready",
    });
    if (scenario === "unrecorded") {
      await assert.rejects(
        server.finalizeInterruptedRun(runId, confirmed),
        /original Code output declaration was not recorded/,
      );
      assert.deepEqual(await server.getRunState(runId), snapshot);
      assert.deepEqual(await server.getRunResult(runId), {
        status: "not-ready",
      });
      return;
    }
    const result = await server.finalizeInterruptedRun(runId, confirmed);
    const { outcome } = await server.getRunOutcome(runId);
    assert.equal(outcome.value, false);
    assert.deepEqual(outcome.status, { kind: "ended", reason: "completed" });
    assert.equal(result.value, false);
    assert.deepEqual(result.execution, { status: "succeeded" });
    assert.deepEqual(result.files, [
      { path: join(original.workDir, "summary.md"), change: "created" },
    ]);
    if (scenario === "empty") assert.equal(result.outputs.status, "none");
    else {
      assert.equal(result.outputs.status, "ready");
      assert.equal(result.outputs.result.summary.path, result.files[0].path);
    }
    assert.deepEqual(
      await server.finalizeInterruptedRun(runId, confirmed),
      result,
    );
    await assertHistoryRebuild(server, runId);
    if (scenario === "changed") {
      await seal(directory);
      const { loom } = await server.loadLoom({ directory });
      const next = await server.startRun({ loom, input: {} });
      const { outputs } = await server.waitRun(next.runId);
      assert.equal(outputs.status, "incomplete");
      assert.equal(
        outputs.issues[0].path,
        join((await server.getRun(next.runId)).workDir, "revised.md"),
      );
    }
  });
}

for (const completed of [false, true]) {
  test(`an interrupted Agent finalizes without its package or model (EXE completion saved: ${completed})`, async (t) => {
    let server;
    t.after(() => server?.stop());
    const facts = { model: "fixture", usage: { outputTokens: 0 } };
    let calls = 0;
    const { kernel, directory, dataDir, start } = await runtimeFixture(t, {
      entryKind: "agent",
      source: `export default {kind:"agent",instructions:"Summarize"};`,
      agent: async () => {
        calls++;
        return { text: "final text", facts };
      },
    });
    const db = new DatabaseSync(join(dataDir, "system.sqlite"));
    t.after(() => db.close());
    const boundary = completed
      ? "runs WHEN NEW.phase='finished'"
      : "executions WHEN NEW.status='succeeded'";
    db.exec(`CREATE TRIGGER stop_completion BEFORE UPDATE ON ${boundary}
    BEGIN SELECT RAISE(FAIL,'completion interrupted'); END`);
    const { runId } = await start({ prompt: "test" });
    await assert.rejects(kernel.waitRun(runId), /completion interrupted/);
    await kernel.stop();
    db.exec("DROP TRIGGER stop_completion");
    await rename(directory, `${directory}-removed`);
    server = await startServer({ dataDir });
    const result = await server.finalizeInterruptedRun(runId, confirmed);
    const { outcome } = await server.getRunOutcome(runId);
    if (completed) {
      assert.equal(result.execution.status, "succeeded");
      assert.equal(outcome.value, "final text");
      assert.deepEqual(result.value, { data: "final text" });
    } else {
      assert.equal(result.execution.status, "failed");
      assert.equal(outcome.status.reason, "failed");
      assert.ok(!Object.hasOwn(outcome, "value"));
      assert.ok(!Object.hasOwn(result, "value"));
    }
    assert.deepEqual(await server.getRunResult(runId), {
      status: "ready",
      result,
    });
    assert.deepEqual((await server.getRunState(runId)).state.usage, {
      outputTokens: { known: 0, reportedBy: 1 },
    });
    const receipts = (await server.listHistory(runId)).filter(
      (entry) => entry.type === "agent-receipt",
    );
    assert.deepEqual(
      (await server.getHistoryEntry(receipts[0].historyId)).data.facts,
      facts,
    );
    assert.equal(calls, 1);
    await assertHistoryRebuild(server, runId);
  });
}
