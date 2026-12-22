import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { applicationOperations } from "../dist/operations.js";
import { decodeResult, decodeEvent } from "../dist/protocol/decode.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";

test("responses validate identities and operation-specific alternatives before reaching clients", () => {
  const runId = randomUUID(),
    requestId = randomUUID(),
    other = randomUUID();
  const accepted = { runId, requestId };
  const upgrade = {
    name: "example",
    previousVersion: "1.0.0",
    version: "1.1.0",
    status: "upgraded",
  };
  assert.deepEqual(
    decodeResult("upgradeLoom", upgrade, { name: "example" }),
    upgrade,
  );
  assert.throws(
    () => decodeResult("upgradeLoom", upgrade, { name: "other" }),
    /package name/,
  );
  assert.throws(() =>
    decodeResult("upgradeLoom", { ...upgrade, version: "latest" }),
  );
  assert.deepEqual(decodeResult("startRun", accepted, { requestId }), accepted);
  assert.throws(() => decodeResult("startRun", { runId }));
  assert.throws(() => decodeResult("startRun", { runId, requestId: "wrong" }));
  assert.throws(
    () => decodeResult("startRun", accepted, { requestId: other }),
    /requestId/,
  );
  assert.throws(
    () =>
      decodeResult(
        "receipt",
        { status: "found", ...accepted },
        { requestId: other },
      ),
    /requestId/,
  );
  assert.throws(() =>
    decodeResult("receipt", { status: "not-found", ...accepted }),
  );
  assert.throws(
    () => decodeResult("resume", { runId }, { runId: other }),
    /runId/,
  );
  assert.throws(() =>
    decodeResult("state", {
      status: "found",
      snapshot: { cursor: "x", state: { runId }, revision: -1 },
    }),
  );
  assert.throws(() =>
    decodeResult("result", { status: "ready", outcome: { runId } }),
  );
  assert.throws(() => decodeResult("answer", { status: "pending" }));
  const opaque = JSON.parse('{"__proto__":"business key","other":false}');
  const detail = {
    status: "found",
    execution: {
      mode: "run",
      kind: "code",
      executionId: randomUUID(),
      createdAt: new Date().toISOString(),
      runId,
      package: { name: "example", version: "1.0.0" },
      input: opaque,
    },
  };
  assert.deepEqual(
    decodeResult("historyDetail", detail).execution.input,
    opaque,
  );
  assert.throws(
    () =>
      decodeResult("historyDetail", detail, {
        runId,
        executionId: randomUUID(),
      }),
    /executionId/,
  );
  assert.throws(() => decodeResult("runs", { entries: [{ runId }] }));
  assert.throws(() => decodeResult("stop", { status: "already-requested" }));
  assert.throws(() => decodeResult("setSettings", { status: "ready" }));
  assert.throws(() => decodeResult("getSettings", { default: { id: 123 } }));
  assert.throws(() =>
    decodeResult("effectiveSettings", {
      unknown: { source: "global", model: { id: "x" } },
    }),
  );
  assert.throws(() =>
    decodeResult("historyDetail", {
      status: "found",
      execution: { mode: "patch", runId },
    }),
  );
});

test("event decoding rejects foreign facts, malformed deltas and inconsistent cursors", () => {
  const runId = randomUUID(),
    executionId = randomUUID(),
    questionId = randomUUID();
  const at = new Date().toISOString();
  const entry = {
    historyId: 1,
    runId,
    at,
    type: "question",
    executionId,
    questionId,
    status: "pending",
  };
  const question = {
    questionId,
    executionId,
    createdAt: at,
    updatedAt: at,
    kind: "question",
    question: { question: "Continue?", mode: "confirm" },
    issues: [],
    status: "pending",
  };
  const change = { set: {}, removed: [], question };
  const updateState = {
    runId,
    revision: 1,
    cursor: "new",
    previousCursor: "old",
    change,
  };
  const event = { entry, cursor: "new", updateState };
  assert.deepEqual(decodeEvent(event, runId), event);
  assert.throws(() => decodeEvent(event, randomUUID()), /runId/);
  assert.throws(() => decodeEvent({ ...event, cursor: "other" }), /cursor/);
  assert.throws(() =>
    decodeEvent({ ...event, entry: { ...entry, type: "unknown" } }),
  );
  assert.throws(
    () =>
      decodeEvent({
        ...event,
        updateState: { ...updateState, runId: randomUUID() },
      }),
    /runId/,
  );
  assert.throws(
    () =>
      decodeEvent({ ...event, entry: { ...entry, questionId: randomUUID() } }),
    /questionId/,
  );
  for (const invalid of [
    { removed: ["runId"] },
    { set: { phase: "missing" } },
    { question: { ...question, issues: 42 } },
    { execution: { executionId, kind: "code", createdAt: at } },
    { set: { files: [{ path: "relative" }] } },
  ]) {
    assert.throws(() =>
      decodeEvent({
        ...event,
        updateState: { ...updateState, change: { ...change, ...invalid } },
      }),
    );
  }
});

test("real snapshots, summaries, details and event envelopes survive JSON decoding", async (t) => {
  const { kernel, directory, start } = await runtimeFixture(t);
  const { call } = applicationOperations(kernel, () => {});
  async function roundTrip(operation, input) {
    const value = JSON.parse(JSON.stringify(await call(operation, input)));
    assert.deepEqual(decodeResult(operation, value, input), value);
    return value;
  }
  await roundTrip("resolveLoom", { directory });
  const { runId, requestId } = await start();
  const selector = { runId };
  const initial = await kernel.getRunState(runId);
  await kernel.waitRun(runId);
  await roundTrip("receipt", { requestId });
  const { snapshot } = await roundTrip("state", selector);
  assert.throws(
    () =>
      decodeResult(
        "state",
        { status: "found", snapshot },
        { runId: randomUUID() },
      ),
    /runId/,
  );
  await roundTrip("result", selector);
  await roundTrip("runs", {});
  const page = await roundTrip("history", selector);
  assert.throws(
    () => decodeResult("history", page, { runId: randomUUID() }),
    /runId/,
  );
  for (const { historyId } of page.entries) {
    const detail = await roundTrip("historyDetail", { runId, historyId });
    assert.throws(
      () =>
        decodeResult("historyDetail", detail, {
          runId,
          historyId: historyId + 1,
        }),
      /historyId/,
    );
  }
  for (const { executionId } of snapshot.state.executions)
    await roundTrip("historyDetail", { runId, executionId });
  for await (const item of kernel.subscribeRunState(runId, {
    cursor: initial.cursor,
    signal: AbortSignal.timeout(10000),
  })) {
    const wire = JSON.parse(JSON.stringify(item));
    assert.deepEqual(decodeEvent(wire, runId), wire);
    if (item.cursor === snapshot.cursor) break;
  }
});
