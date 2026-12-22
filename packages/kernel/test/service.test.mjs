import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  access,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  acquireKernel,
  connectKernel,
  observeRun,
  probeKernel,
} from "@intloom/kernel/client";
import {
  kernelProtocolVersion,
  mergeRunStateUpdate,
} from "@intloom/kernel/protocol";
import { startServer } from "../dist/diagnostics.js";
import { prepared } from "./fixtures/data.mjs";

test("only recorded readable files inside the Run directory are offered, including after a failure", async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-file-lookup-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const workDir = join(root, "work");
  await mkdir(workDir);
  const outside = join(root, "outside.txt");
  const directory = await prepared(root);
  await writeFile(
    join(directory, "main.js"),
    `export default {kind:"code",async fn(_,c){
    await c.fs.write({deliver:true,path:"receipt.txt",content:"confirmed"});
    await c.fs.write({deliver:true,path:${JSON.stringify(outside)},content:"outside"});
    await c.fs.write({path:"description.txt",content:"not a receipt"});
    throw Error("After delivery");
  }};`,
  );
  await seal(directory);
  const client = await acquireKernel({ dataDir: join(root, "data") });
  try {
    const { loom } = await client.call("resolveLoom", { directory });
    const { runId } = await client.call("startRun", {
      loom,
      input: {},
      workDir,
    });
    const run = { runId };
    for await (const { state } of observeRun(client, run.runId, {
      signal: AbortSignal.timeout(15_000),
    })) {
      if (state.status.kind === "ended") break;
    }
    const original = await client.call("result", run);
    assert.equal(original.outcome.status.reason, "failed");
    const locate = (path) => client.call("locateRunFile", { ...run, path });
    const path = join(workDir, "receipt.txt");
    assert.deepEqual(await locate(path), { status: "available", path });
    assert.equal((await locate(outside)).status, "not-recorded");
    assert.equal(
      (await locate(join(workDir, "description.txt"))).status,
      "not-recorded",
    );
    assert.equal(
      (await client.call("locateRunFile", { runId: randomUUID(), path }))
        .status,
      "not-found",
    );
    await rename(path, join(root, "moved.txt"));
    assert.equal((await locate(path)).status, "unavailable");
    await symlink(outside, path);
    assert.equal((await locate(path)).status, "outside-work-dir");
    await rm(path);
    await mkdir(path);
    assert.equal((await locate(path)).status, "unavailable");
    assert.deepEqual(await client.call("result", run), original);
  } finally {
    await client.call("stop", { force: true });
  }
});

test("two cold starters share one directory owner; HTTP answers, replay and shutdown survive client exits", {
  timeout: 30_000,
}, async () => {
  const root = await mkdtemp(join(tmpdir(), "intloom-http-"));
  const dataDir = join(root, "data");
  const alias = join(root, "alias");
  const absent = { runId: randomUUID() };
  const directory = await prepared(root);
  await writeFile(
    join(directory, "main.js"),
    `import { z } from ${JSON.stringify(import.meta.resolve("zod"))};
    export default {kind:"code",async fn(_,c) {
    return (await c.user.ask({mode:"text",question:"Name?",allowDefer:true,schema:z.string().refine(async value => value.trim().length >= 2, "Name too short").transform(async value => value.trim())})).value;
  }};`,
  );
  await seal(directory);
  try {
    assert.equal(await probeKernel({ dataDir }), undefined);
    await assert.rejects(access(dataDir), { code: "ENOENT" });
    await symlink(root, alias);
    const [first, second] = await Promise.all([
      acquireKernel({ dataDir }),
      acquireKernel({ dataDir: join(alias, "data") }),
    ]);
    assert.deepEqual(first.info, second.info);
    const { port, instanceId, protocolVersion } = first.info;
    assert.equal(kernelProtocolVersion, "0.18");
    assert.equal(protocolVersion, kernelProtocolVersion);
    const raw = (op, input, headers = {}) =>
      fetch(`http://127.0.0.1:${port}/v${protocolVersion}/${op}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(input),
      });
    for (const version of ["1", "0.6", "0.6-command-lab", "0.17"]) {
      const legacy = await fetch(`http://127.0.0.1:${port}/v${version}/stop`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      assert.equal(legacy.status, 404);
    }
    for (const [op, input] of [
      ["runs", { cursor: "broken!" }],
      ["runs", { text: 1 }],
      ["runs", { search: "unsupported" }],
      ...[
        {},
        { historyId: 1, executionId: randomUUID() },
        { historyId: 0 },
        { historyId: -1 },
        { historyId: 1.5 },
        { historyId: Number.MAX_SAFE_INTEGER + 1 },
        { historyId: "1" },
        { historyId: 1, other: true },
        { exeId: randomUUID() },
        { executionId: "invalid" },
        { runId: "invalid", historyId: 1 },
      ].map((selector) => ["historyDetail", { ...absent, ...selector }]),
      ...[
        { env: { "": "x" } },
        { env: { "A=B": "x" } },
        { env: { "A\0B": "x" } },
        { env: { A: "b\0c" } },
        { env: { A: false } },
        { processesStopped: true },
        { input: {} },
        { step: "other" },
      ].map((options) => ["resume", { ...absent, ...options }]),
      ["getSettings", { scope: "project" }],
      ["setSettings", { scope: "project", settings: {} }],
      ["resume", absent],
      ["state", { runId: "invalid" }],
    ]) {
      const response = await raw(op, input);
      assert.equal(response.status, 400, op);
      const { error } = await response.json();
      assert.equal(error.type, "validation", op);
      if (op === "resume" && input !== absent)
        assert.equal(error.message, "Invalid Kernel request");
    }
    for (const op of ["state", "history", "result", "cancel"])
      assert.deepEqual(await (await raw(op, absent)).json(), {
        status: "not-found",
      });
    const invalidEncoding = await fetch(
      `http://127.0.0.1:${port}/v${protocolVersion}/setSettings`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: Buffer.concat([
          Buffer.from('{"scope":"global","settings":{"default":{"id":"model/'),
          Buffer.from([0xc3]),
          Buffer.from('"}}}'),
        ]),
      },
    );
    assert.equal(invalidEncoding.status, 400);
    assert.equal((await invalidEncoding.json()).error.type, "validation");
    assert.deepEqual(await first.call("getSettings", { scope: "global" }), {});
    const { loom } = await first.call("resolveLoom", { directory });
    const older = await first.call("startRun", { loom, input: {} });
    const newer = await second.call("startRun", { loom, input: {} });
    assert.equal(
      (await raw("stop", { force: true }, { "if-match": `"${randomUUID()}"` }))
        .status,
      412,
    );
    assert.deepEqual(await first.call("stop", { force: false }), {
      status: "confirmation-required",
    });
    const page = await second.call("runs", {
      order: "desc",
      active: true,
      limit: 1,
    });
    assert.equal(page.entries[0].runId, newer.runId);
    assert.equal(
      (
        await second.call("runs", {
          order: "desc",
          active: true,
          cursor: page.nextCursor,
        })
      ).entries[0].runId,
      older.runId,
    );
    await assert.rejects(
      second.call("runs", { order: "desc", cursor: page.nextCursor }),
      { type: "validation", message: /Cursor/ },
    );
    assert.equal((await second.call("runs", {})).entries[0].runId, older.runId);
    let { snapshot } = await first.call("state", older);
    const events = { signal: AbortSignal.timeout(10_000) };
    if (!snapshot.state.questions.length)
      for await (const { updateState } of first.subscribeRunState(older.runId, {
        ...events,
        cursor: snapshot.cursor,
      })) {
        if (updateState) snapshot = mergeRunStateUpdate(snapshot, updateState);
        if (snapshot.state.questions.length) break;
      }
    const { questionId, question } = snapshot.state.questions[0];
    assert.deepEqual(question, {
      mode: "text",
      question: "Name?",
      allowDefer: true,
    });
    const refused = await raw("answer", {
      questionId,
      answer: { status: "skipped" },
    });
    assert.equal(refused.status, 400);
    assert.deepEqual((await refused.json()).error, {
      type: "validation",
      message: "This question does not allow skipping",
      details: { questionId },
    });
    assert.deepEqual((await first.call("state", older)).snapshot, snapshot);
    const answer = (value) =>
      second.call("answer", {
        questionId,
        answer: { status: "answered", value },
      });
    const invalid = await answer("x");
    assert.equal(invalid.question.questionId, questionId);
    assert.deepEqual(invalid.question.question, question);
    assert.equal(invalid.question.issues[0].message, "Name too short");
    await second.call("answer", { questionId, answer: { status: "deferred" } });
    assert.deepEqual(await answer(" Ada "), { status: "accepted" });
    await assert.rejects(
      answer("late"),
      (error) => error.details?.status === "answered",
    );
    for await (const { updateState } of first.subscribeRunState(older.runId, {
      ...events,
      cursor: snapshot.cursor,
    })) {
      if (updateState) snapshot = mergeRunStateUpdate(snapshot, updateState);
      if (snapshot.state.status.kind === "ended") break;
    }
    assert.deepEqual(snapshot, (await second.call("state", older)).snapshot);
    assert.equal(snapshot.state.questions.length, 0);
    assert.equal(snapshot.state.recordedQuestions[0].status, "answered");
    assert.deepEqual(snapshot.state.recordedQuestions[0].question, question);
    assert.deepEqual(snapshot.state.recordedQuestions[0].issues, []);
    assert.equal(
      Object.hasOwn(snapshot.state.recordedQuestions[0], "draft"),
      false,
    );
    const outcome = await second.call("result", older);
    assert.equal(outcome.outcome.value, "Ada");
    assert.deepEqual(await first.call("cancel", older), { status: "ended" });
    assert.deepEqual(await (await raw("stop", { force: true })).json(), {
      status: "stopped",
    });
    assert.equal(await probeKernel({ dataDir }), undefined);
    const reopened = await acquireKernel({ dataDir });
    assert.notEqual(reopened.info.instanceId, instanceId);
    assert.deepEqual(await reopened.call("result", older), outcome);
    assert.equal(
      (await reopened.call("result", newer)).outcome.status.reason,
      "cancelled",
    );
  } finally {
    await (await probeKernel({ dataDir }))?.call("stop", { force: true });
    await rm(root, { recursive: true, force: true });
  }
});

test("an embedded owner or an incompatible HTTP protocol is reported before any operation", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "intloom-embedded-"));
  const embedded = await startServer({ dataDir });
  try {
    await assert.rejects(
      acquireKernel({ dataDir }),
      /owns this dataDir without an HTTP endpoint/,
    );
    assert.deepEqual((await embedded.listRuns()).entries, []);
  } finally {
    await embedded.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
  const requests = [];
  let advertised;
  const http = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.end(
      JSON.stringify({
        dataDir,
        instanceId: randomUUID(),
        port: http.address().port,
        kernelVersion: "0.6.0",
        protocolVersion: advertised,
        supportedLoomProtocols: ["0.8"],
      }),
    );
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  try {
    for (advertised of [
      "0.6",
      "0.6-command-lab",
      "0.7",
      "0.8",
      "0.9",
      "0.10",
      "0.11",
      "0.12",
      "0.13",
      "0.14",
      "0.15",
      "0.16",
      "0.17",
      "0.19",
    ]) {
      requests.length = 0;
      await assert.rejects(connectKernel(http.address().port), {
        message: `Kernel 0.6.0 uses protocol ${advertised}; this client supports 0.18`,
      });
      assert.deepEqual(requests, ["GET /service"]);
    }
  } finally {
    http.close();
  }
});
