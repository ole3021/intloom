import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { startServer } from "../dist/diagnostics.js";
import { RunStateGapError } from "../dist/index.js";
import {
  executionSchema,
  historyMaterialsSchema,
  runSchema,
  stateUpdatesSchema,
} from "../dist/persistence/schema.js";
import { fixture } from "./fixtures/data.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

test("v10 questions retain their IDs and drafts; old authorizations are readable but never answerable", async (t) => {
  const { dataDir, root } = await fixture(t);
  await mkdir(dataDir);
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  const at = "2026-10-02T00:00:00.000Z";
  const runId = randomUUID(),
    exeId = randomUUID();
  const questionId = randomUUID(),
    authId = randomUUID();
  const input = { id: "business id", interactions: ["unchanged"] };
  const loom = {
    name: "@fixture/legacy",
    version: "1.0.0",
    schemaVersion: "0.6",
    source: "installed",
    directory: join(root, "old"),
  };
  const initial = {
    runId,
    loom,
    input,
    entryKind: "code",
    owner: { id: randomUUID(), pid: 1 },
    workDir: root,
    tempDir: join(root, "scratch"),
    phase: "preparing",
    createdAt: at,
    updatedAt: at,
    processes: [],
    interactions: [],
    files: [],
    cleanupFailures: [],
  };
  const pending = {
    id: questionId,
    question: { mode: "text", question: "Name?" },
    status: "pending",
    draft: input,
    issues: [],
  };
  const question = {
    ...pending,
    kind: "question",
    exeId,
    createdAt: at,
    updatedAt: at,
  };
  const auth = {
    id: authId,
    kind: "authorization",
    exeId,
    createdAt: at,
    updatedAt: at,
    status: "pending",
    request: { kind: "path", path: root, operation: "read" },
  };
  const previousAuth = { ...auth, id: randomUUID(), status: "answered" };
  const exe = {
    exeId,
    mode: "run",
    runId,
    kind: "code",
    package: { name: loom.name, version: loom.version },
    createdAt: at,
  };
  try {
    db.exec(
      `${executionSchema}${runSchema}${stateUpdatesSchema}${historyMaterialsSchema} PRAGMA user_version=10;`,
    );
    db.prepare(
      "INSERT INTO runs(run_id,loom_id,phase,record) VALUES(?,?,?,?)",
    ).run(
      runId,
      loom.name,
      "running",
      JSON.stringify({
        ...initial,
        entryExeId: exeId,
        phase: "running",
        interactions: [question, previousAuth, auth],
      }),
    );
    db.prepare(
      "INSERT INTO executions(execution_id,mode,run_id,loom_id,version,status,record) VALUES(?,'run',?,?,?,'recorded',?)",
    ).run(exeId, runId, loom.name, loom.version, JSON.stringify(exe));
    const append = db.prepare(
      "INSERT INTO run_events(run_id,record,material) VALUES(?,?,?)",
    );
    for (const [type, data, material] of [
      ["created", initial],
      [
        "exe",
        { exeId, action: "created" },
        { entryExeId: exeId, createdExe: exe },
      ],
      ["phase", { phase: "running" }],
      ["interaction", question],
      [
        "answer",
        {
          id: questionId,
          answer: { status: "answered", value: input },
          result: { status: "pending", interaction: pending },
        },
      ],
      ["interaction", previousAuth],
      [
        "answer",
        { id: previousAuth.id, answer: "deny", result: { status: "accepted" } },
      ],
      ["interaction", auth],
    ])
      append.run(
        runId,
        JSON.stringify({ type, data, at, runId }),
        material ? JSON.stringify(material) : null,
      );
    db.prepare("INSERT INTO run_state_updates VALUES(?,1,?)").run(
      runId,
      JSON.stringify({ set: { interactions: [question, auth] }, removed: [] }),
    );
  } finally {
    db.close();
  }

  const server = await startServer({ dataDir });
  try {
    const current = await server.getRunState(runId);
    assert.equal(current.state.questions.length, 1);
    const [migrated] = current.state.questions;
    assert.equal(migrated.questionId, questionId);
    assert.ok(!Object.hasOwn(migrated, "id"));
    assert.deepEqual(migrated.draft, input);
    const run = await server.getRun(runId);
    assert.deepEqual(run.input, input);
    assert.deepEqual(run.authorizations, [previousAuth, auth]);
    assert.ok(!("declaredOutputs" in run));
    const history = await server.listHistory(runId);
    const answer = history.find((entry) => entry.type === "answer");
    assert.equal(answer.questionId, questionId);
    const { data } = await server.getHistoryEntry(answer.historyId);
    assert.equal(data.result.question.questionId, questionId);
    assert.deepEqual(data.answer.value, input);
    assert.deepEqual(
      (
        await server.getHistoryEntry(
          history.find((entry) => entry.type === "authorization-answer")
            .historyId,
        )
      ).data,
      { id: previousAuth.id, answer: "deny", result: { status: "accepted" } },
    );
    assert.equal(
      history.filter((entry) => entry.type === "authorization").length,
      2,
    );
    await assert.rejects(
      server.submitAnswer(authId, "once"),
      /No active question/,
    );
    await assertHistoryRebuild(server, runId);
    const cursor = JSON.parse(
      Buffer.from(current.cursor, "base64url").toString(),
    );
    const legacy = Buffer.from(
      JSON.stringify({ ...cursor, position: 1 }),
    ).toString("base64url");
    assert.throws(
      () => server.subscribeRunState(runId, { cursor: legacy }),
      RunStateGapError,
    );
  } finally {
    await server.stop();
  }
});
