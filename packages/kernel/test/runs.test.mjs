import assert from "node:assert/strict";
import { readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { LoomError, openKernelData, runResultSchema } from "../dist/index.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("concurrent Runs have distinct processes and cancellation does not stop a sibling", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    output: { summary: { type: "markdown", path: "summary.md" } },
    source: `export default { async fn(input, context) {
      await context.user.ask({ question: "Ready " + input.prompt, mode: "confirm" });
      await context.fs.write({ path: "summary.md", content: input.prompt });
    } };`,
  });
  const [first, second] = await Promise.all([
    start({ prompt: "first" }),
    start({ prompt: "second" }),
  ]);
  const [, answer] = await Promise.all([
    interaction(kernel, first.runId),
    interaction(kernel, second.runId),
  ]);
  const [a, b] = await Promise.all([
    kernel.getRun(first.runId),
    kernel.getRun(second.runId),
  ]);
  assert.notEqual(a.processes[0].pid, b.processes[0].pid);
  assert.equal(a.workDir, b.workDir);
  assert.notEqual(a.tempDir, b.tempDir);
  await kernel.cancelRun(first.runId);
  await kernel.submitAnswer(answer.data.id, {
    status: "answered",
    value: true,
  });
  const [cancelled, succeeded] = await Promise.all([
    kernel.waitRun(first.runId),
    kernel.waitRun(second.runId),
  ]);
  assert.equal(cancelled.execution.status, "cancelled");
  assert.equal(succeeded.execution.status, "succeeded");
  assert.equal(
    await readFile(succeeded.outputs.result.summary.path, "utf8"),
    "second",
  );
});

test("loading errors retain the preparing Run without recording an EXE", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `throw new Error("module binding failure"); export default { fn() {} };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.runId, runId);
  assert.equal(result.execution.status, "failed");
  assert.equal(result.execution.error.type, "load");
  assert.equal(result.execution.error.cause.message, "module binding failure");
  const run = await kernel.getRun(runId);
  assert.equal(run.entryExecutionId, undefined);
  assert.deepEqual((await kernel.listExecutions({ runId })).entries, []);
  await assert.rejects(stat(run.tempDir), { code: "ENOENT" });
});

test("ordinary helpers share one Code EXE with context, Store and replayable events", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    output: { summary: { type: "markdown", path: "summary.md" } },
    source: `export default { async fn(_, context) {
      const add = 4;
      async function helper(value) {
        await context.store.set("helper", value + add);
        return value + add;
      }
      const answer = await helper(3);
      await context.fs.write({ path: "summary.md", content: String(answer) });
      if ("exec" in context || "reject" in context || "scope" in context) throw new Error("obsolete capability");
      return answer;
    } };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.execution, { status: "succeeded" });
  assert.equal(result.value, 7);
  assert.equal(result.outputs.status, "ready");
  assert.deepEqual(runResultSchema.parse(result), result);
  const run = await kernel.getRun(runId);
  assert.equal(await readFile(join(run.workDir, "summary.md"), "utf8"), "7");
  await assert.rejects(stat(run.tempDir), { code: "ENOENT" });
  assert.equal(await (await kernel.getStore(run.loom.name)).get("helper"), 7);
  const executions = (await kernel.listExecutions({ runId })).entries;
  assert.equal(executions.length, 1);
  assert.equal(executions[0].completion.value, 7);
  const events = [];
  for await (const event of kernel.observeRun(runId)) events.push(event);
  assert.equal(events[0].type, "created");
  assert.equal(events.at(-1).type, "finished");
  const cursor = events[2].cursor;
  const replay = [];
  for await (const event of kernel.observeRun(runId, { cursor }))
    replay.push(event);
  assert.deepEqual(replay, events.slice(3));
  await kernel.close();
  const data = await openKernelData({ dataDir });
  t.after(() => data.close());
  assert.deepEqual(await data.getRun(runId), run);
  assert.deepEqual(
    (await data.listRunEvents(runId, { cursor })).entries,
    replay,
  );
});

test("selected inputs resolve once and Storage records an exported file in an explicit workspace", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, root, workspace } = await runtimeFixture(t, {
    useWorkDir: true,
    requireWorkDir: true,
    permissions: ["storage.create"],
    source: `export default { async fn(input, context) {
      if (process.cwd() !== context.workDir) throw new Error("cwd");
      await context.storage.save({ filename: "summary.md", content: await context.fs.read({ path: input.files[0] }) });
      throw new Error("business failed after writing");
    } };`,
  });
  const source = join(root, "original.txt");
  const link = join(root, "input-link.txt");
  await writeFile(source, "original material");
  await symlink(source, link);
  const { runId } = await start({ files: [link], folders: [] });
  const result = await kernel.waitRun(runId);
  const run = await kernel.getRun(runId);
  assert.equal(run.workDir, workspace);
  assert.deepEqual(run.input, { files: [link], folders: [] });
  assert.deepEqual((await kernel.getExecution(run.entryExecutionId)).input, {
    files: [source],
    folders: [],
  });
  assert.equal(result.execution.status, "failed");
  assert.deepEqual(result.files, [
    { path: join(workspace, "summary.md"), change: "created" },
  ]);
  assert.equal(
    await readFile(join(workspace, "summary.md"), "utf8"),
    "original material",
  );
});

test("questions preserve executable refinements, retry, defer and skip through IPC", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default { async fn(_, context) {
      const secret = "precise answer";
      const response = await context.user.ask({
        question: "Evidence?", mode: "text", allowDefer: true,
        schema: z.string().refine(value => value === secret, "Use the precise answer"),
      });
      await context.store.set("answer", response);
      await context.user.ask({ question: "Optional?", mode: "confirm", allowSkip: true });
      const answer = await context.user.ask({ question: "Continue?", mode: "confirm" });
      if (answer.value !== false) throw new Error("expected false without rejecting");
    } };`,
  });
  const { runId } = await start();
  const first = await interaction(kernel, runId);
  const deferred = await kernel.submitAnswer(first.data.id, {
    status: "deferred",
  });
  assert.equal(deferred.interaction.status, "deferred");
  const invalid = await kernel.submitAnswer(first.data.id, {
    status: "answered",
    value: "wrong",
  });
  assert.equal(invalid.status, "pending");
  assert.match(invalid.interaction.issues[0].message, /precise/);
  assert.equal(invalid.interaction.draft, "wrong");
  assert.deepEqual(
    await kernel.submitAnswer(first.data.id, {
      status: "answered",
      value: "precise answer",
    }),
    { status: "accepted" },
  );
  const second = await interaction(
    kernel,
    runId,
    first.cursor,
    (item) => item.id !== first.data.id,
  );
  await kernel.submitAnswer(second.data.id, { status: "skipped" });
  const third = await interaction(
    kernel,
    runId,
    second.cursor,
    (item) => item.id !== second.data.id,
  );
  await kernel.submitAnswer(third.data.id, {
    status: "answered",
    value: false,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const run = await kernel.getRun(runId);
  assert.deepEqual(
    run.interactions.map((item) => item.status),
    ["answered", "skipped", "answered"],
  );
  const answers = (await kernel.listRunEvents(runId)).entries.filter(
    (event) => event.type === "answer",
  );
  assert.equal(answers.length, 5);
});

test("output checks are independent of conclusion and include partial files and empty folders", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    output: {
      summary: { type: "markdown", path: "missing.md" },
      files: { type: "files", paths: ["one.txt", "two.txt"] },
      folder: { type: "folder", path: "empty" },
    },
    source: `export default { async fn(_, context) {
      await context.fs.mkdir({ path: "empty" });
      await context.fs.write({ path: "one.txt", content: "" });
    } };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.equal(result.outputs.status, "incomplete");
  assert.equal(result.outputs.issues.length, 3);
  assert.equal(result.outputs.result.files.paths.length, 1);
  assert.equal(result.outputs.result.folder.type, "folder");
  assert.deepEqual(result.outputs.current, {});
});

test("request failures precede Runs, invalid business input has no EXE, and raw Date cannot reach output parsing", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, loom, start } = await runtimeFixture(t, {
    inputSchema: true,
    requireWorkDir: true,
    useWorkDir: true,
    source: `export const inputSchema = z.object({ prompt: z.string().min(1) });
      export default { fn: () => new Date(), outputSchema: z.date().transform(date => date.toISOString()) };`,
  });
  await assert.rejects(
    kernel.startRun({ loom, input: { prompt: "ok" } }),
    LoomError,
  );
  assert.equal((await kernel.listRuns()).entries.length, 0);
  const rejected = await start({});
  const failure = (await kernel.waitRun(rejected.runId)).execution;
  assert.equal(failure.error.type, "validation");
  assert.deepEqual(failure.error.details.issues[0].path, ["prompt"]);
  assert.equal((await kernel.listExecutions(rejected)).entries.length, 0);
  const invoked = await start({ prompt: "ok" });
  const result = await kernel.waitRun(invoked.runId);
  assert.equal(result.execution.error.details.stage, "raw-output");
  assert.equal((await kernel.listExecutions(invoked)).entries.length, 1);
});
