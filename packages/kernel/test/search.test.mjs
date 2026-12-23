import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { openDataResources } from "../dist/data.js";
import { applicationOperations } from "../dist/operations.js";
import { fixture } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("search keeps all matching questions, accepted receipts and labels, excluding drafts and unselected options", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default {kind:"code",async fn(input, c) {
      await Promise.all([
        c.user.ask({mode:"single",question:"Choose activity", options:[
          {value:"hike",label:"登山"}, {value:"walk",label:"散步"}]}),
        c.user.ask({mode:"text",question:"Choose date",schema:z.string().min(20),allowDefer:true}),
        c.user.ask({mode:"confirm",question:"Choose now",allowSkip:true})
      ]);
      return "done";
    }};`,
  });
  const { dispatch } = applicationOperations(kernel, () => {});
  const { runId } = await start();
  await interaction(
    kernel,
    runId,
    undefined,
    (q) => q.question.mode === "confirm",
  );
  const snapshot = (await kernel.getRunState(runId)).state;
  const [choice, date, confirm] = ["single", "text", "confirm"].map((mode) =>
    snapshot.questions.find((q) => q.question.mode === mode),
  );
  const hits = async (text) =>
    (await dispatch("runs", { text })).entries[0]?.hits ?? [];
  const answer = (q, answer) => kernel.submitAnswer(q.questionId, answer);
  const { execution } = await dispatch("historyDetail", {
    runId,
    executionId: date.executionId,
  });
  assert.equal(Object.hasOwn(execution, "completion"), false);
  assert.equal(
    (await answer(date, { status: "answered", value: "invalid-draft" })).status,
    "pending",
  );
  await answer(date, { status: "deferred" });
  await answer(choice, {
    status: "answered",
    value: { kind: "option", value: "hike" },
  });
  await answer(confirm, { status: "skipped" });
  const group = await hits("  CHOOSE  ");
  assert.equal(group.length, 3);
  assert.equal(group[0].questionId, date.questionId);
  assert.deepEqual(
    group.map((hit) => hit.source),
    ["question", "receipt", "receipt"],
  );
  for (const text of ["invalid-draft", "散步", "walk"])
    assert.deepEqual(await hits(text), []);
  const [accepted] = await hits("登山");
  assert.equal(accepted.questionId, choice.questionId);
  assert.equal(accepted.excerpt, "登山");
  for (const text of ["HIKE", choice.questionId]) {
    const [hit] = await hits(text);
    assert.equal(hit.historyId, accepted.historyId);
    assert.equal(hit.source, "receipt");
  }
  assert.equal(
    (await dispatch("historyDetail", { runId, historyId: accepted.historyId }))
      .entry.data.answer.value.value,
    "hike",
  );
  assert.equal((await hits(confirm.questionId))[0].source, "receipt");
  assert.equal(kernel.listActiveRuns({ text: "登山" }).entries.length, 1);
  await kernel.cancelRun(runId);
  await kernel.waitRun(runId);
  assert.equal((await hits(date.questionId))[0].source, "receipt");
  assert.deepEqual(await hits("invalid-draft"), []);
});

test("only recorded output paths and business values are searchable, with bounded single-line excerpts", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    output: { report: { type: "markdown", path: "declared.md" } },
    source: `export default {kind:"code",async fn(_,c) {
      await c.fs.write({deliver:true,path:"written.md",content:"hidden-file-content"});
      await c.fs.write({path:"declared.md",content:"another-hidden-content"});
      return "🌐".repeat(180)+"\\nSome FIND-ME result written.md 🌐"+"🌐".repeat(170);
    }};`,
  });
  const { runId } = await start({ prompt: "hidden-original-input" });
  await kernel.waitRun(runId);
  const search = async (text) =>
    (await kernel.listRuns({ text })).entries[0]?.hits[0];
  for (const text of ["written.md", "declared.md"])
    assert.equal((await search(text)).source, "file");
  for (const text of [
    "hidden-original-input",
    "hidden-file-content",
    "another-hidden-content",
    ".*",
    "%written%",
  ]) {
    assert.equal(await search(text), undefined);
  }
  const result = await search("find-me");
  assert.equal(result.source, "result");
  assert.ok([...result.excerpt].length <= 160);
  assert.match(result.excerpt, /^….*FIND-ME.*…$/u);
  assert.doesNotMatch(result.excerpt, /[\n\r\uFFFD]/u);
  assert.ok(result.excerpt.isWellFormed());
});

test("text filters the complete ordered candidate set before Run pagination and binds cursors", async (t) => {
  const { dataDir, root } = await fixture(t);
  const { data, runs } = await openDataResources({ dataDir });
  try {
    const create = (projectDir, displayName, source) => {
      const name = "@fixture/lookup";
      const runId = randomUUID();
      const record = {
        runId,
        loom: {
          name,
          source,
          directory: join(root, "removed"),
          version: "4.2.0",
          loomProtocol: "0.8",
          ...(projectDir && { projectDir }),
          ...(source === "npm-global" && { globalModulesDir: root }),
        },
        entryKind: "code",
        input: {},
        owner: { id: randomUUID(), pid: 1 },
        workDir: root,
        tempDir: root,
        phase: "running",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        files: [],
        questions: [],
        processes: [],
        cleanupFailures: [],
        ...(displayName && { displayName }),
      };
      runs.create(record);
      return runId;
    };
    const before = create(
      join(root, "old-project"),
      "演示 Demo",
      "npm-project",
    );
    for (let i = 0; i < 101; i++) create(undefined, undefined, "installed");
    const after = create(join(root, "moved-project"), "Demo 2", "npm-global");
    const old = await data.listRuns({ limit: 2 });
    const legacyScope = createHash("sha256")
      .update(JSON.stringify([data.dataDir, "runs", null, null]))
      .digest("hex");
    const legacyCursor = Buffer.from(
      JSON.stringify({ version: 1, scope: legacyScope, position: 2 }),
    ).toString("base64url");
    assert.equal(old.nextCursor, legacyCursor);
    assert.equal(
      (await data.listRuns({ cursor: legacyCursor, limit: 200 })).entries
        .length,
      101,
    );
    assert.deepEqual(old, await data.listRuns({ text: "  ", limit: 2 }));
    assert.ok(old.entries.every((row) => !Object.hasOwn(row, "hits")));
    assert.ok(!Object.hasOwn(old.entries[1], "displayName"));
    assert.equal(
      (await data.getRunState(before)).state.displayName,
      "演示 Demo",
    );
    assert.ok(
      !Object.hasOwn(
        (await data.getRunState(old.entries[1].runId)).state,
        "displayName",
      ),
    );
    const first = await data.listRuns({ text: "  DeMo  ", limit: 1 });
    assert.equal(first.entries[0].runId, before);
    assert.equal(first.entries[0].hits[0].source, "run");
    assert.ok(first.nextCursor);
    const last = await data.listRuns({
      text: "demo",
      cursor: first.nextCursor,
      limit: 1,
    });
    assert.equal(last.entries[0].runId, after);
    assert.ok(!last.nextCursor);
    const desc = await data.listRuns({
      text: "project",
      order: "desc",
      status: "open",
      phase: "running",
      loomId: "@fixture/lookup",
    });
    assert.deepEqual(
      desc.entries.map((entry) => entry.runId),
      [after, before],
    );
    assert.equal(
      (await data.listRuns({ text: "moved-project" })).entries[0].runId,
      after,
    );
    assert.equal(
      (await data.listRuns({ text: "4.2.0", limit: 200 })).entries.length,
      103,
    );
    const query = { text: "@fixture", order: "desc", limit: 100 };
    const turn = setImmediate("yielded");
    const searching = data.listRuns(query);
    assert.equal(await Promise.race([turn, searching]), "yielded");
    const page = await searching;
    assert.equal(page.entries.length, 100);
    assert.ok(page.nextCursor);
    const tail = await data.listRuns({ ...query, cursor: page.nextCursor });
    assert.equal(tail.nextCursor, undefined);
    assert.deepEqual(
      [...page.entries, ...tail.entries].map(({ hits, ...summary }) => summary),
      (await data.listRuns({ order: "desc", limit: 200 })).entries,
    );
    assert.deepEqual(
      await data.listRuns({ text: "moved-project", status: "ended" }),
      { entries: [] },
    );
    assert.equal(
      (await data.listRuns({ text: after.toUpperCase() })).entries[0].runId,
      after,
    );
    for (const query of [
      { text: "other", cursor: first.nextCursor },
      { cursor: first.nextCursor },
      { text: "demo", cursor: old.nextCursor },
      { text: "demo", order: "desc", cursor: first.nextCursor },
    ])
      await assert.rejects(data.listRuns(query), {
        type: "validation",
        message: /Cursor/,
      });
  } finally {
    await data.close();
  }
});
