import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { openKernelData } from "../dist/data.js";
import { LoomError, runResultSchema } from "../dist/index.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("concurrent Runs have distinct processes and cancellation does not stop a sibling", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    output: { summary: { type: "markdown", path: "summary.md" } },
    source: `export default { kind: "code", async fn(input, context) {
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
  assert.notEqual(a.workDir, b.workDir);
  assert.notEqual(a.tempDir, b.tempDir);
  await kernel.cancelRun(first.runId);
  await kernel.submitAnswer(answer.data.questionId, {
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

test("loading errors retain the preparing Run without recording an Execution", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, directory } = await runtimeFixture(t);
  await writeFile(
    join(directory, "main.js"),
    'if(process.send)throw new Error("module binding failure");export default {kind:"code",fn(){}}',
  );
  await seal(directory);
  const { runId } = await kernel.startRun({
    loom: (await kernel.resolveLoom({ directory })).loom,
    input: {},
  });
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

test("ordinary helpers share one Code Execution with context, Store and replayable events", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    output: { summary: { type: "markdown", path: "summary.md" } },
    source: `export default { kind: "code", async fn(_, context) {
      const add = 4;
      async function helper(value) {
        await context.storage.set("helper", value + add,{scope:"loom"});
        return context.storage.get("helper",{scope:"loom"});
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
  assert.equal("getStore" in kernel, false);
  const executions = (await kernel.listExecutions({ runId })).entries;
  assert.equal(executions.length, 1);
  assert.equal(executions[0].completion.value, 7);
  const history = await kernel.listHistory(runId);
  assert.equal(history[0].type, "created");
  assert.equal(history.at(-1).type, "finished");
  await kernel.stop();
  const data = await openKernelData({ dataDir });
  t.after(() => data.close());
  assert.deepEqual(await data.getRun(runId), run);
  assert.deepEqual(await data.listHistory(runId), history);
});

test("selected inputs resolve once and Storage records an exported file in an explicit workspace", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, root, workspace } = await runtimeFixture(t, {
    useWorkDir: true,
    requireWorkDir: true,
    permissions: ["storage.create"],
    source: `export default { kind: "code", async fn(input, context) {
      if (process.cwd() !== context.workDir) throw new Error("cwd");
      await context.fs.write({deliver:true,path: "summary.md", content: await context.fs.read({ path: input.files[0] }) });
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
    source: `export default { kind: "code", async fn(_, context) {
      const secret = "precise answer";
      const response = await context.user.ask({
        question: "Evidence?", mode: "text", allowDefer: true,
        schema: z.string().refine(value => value === secret, "Use the precise answer"),
      });
      await context.storage.set("answer", response,{scope:"loom"});
      await context.user.ask({ question: "Optional?", mode: "confirm", allowSkip: true });
      const answer = await context.user.ask({ question: "Continue?", mode: "confirm" });
      if (answer.value !== false) throw new Error("expected false without rejecting");
    } };`,
  });
  const { runId } = await start();
  const first = await interaction(kernel, runId);
  const deferred = await kernel.submitAnswer(first.data.questionId, {
    status: "deferred",
  });
  assert.equal(deferred.question.status, "deferred");
  const invalid = await kernel.submitAnswer(first.data.questionId, {
    status: "answered",
    value: "wrong",
  });
  assert.equal(invalid.status, "pending");
  assert.match(invalid.question.issues[0].message, /precise/);
  assert.equal(invalid.question.draft, "wrong");
  assert.deepEqual(
    await kernel.submitAnswer(first.data.questionId, {
      status: "answered",
      value: "precise answer",
    }),
    { status: "accepted" },
  );
  const second = await interaction(
    kernel,
    runId,
    first.cursor,
    (item) => item.questionId !== first.data.questionId,
  );
  await kernel.submitAnswer(second.data.questionId, { status: "skipped" });
  const third = await interaction(
    kernel,
    runId,
    second.cursor,
    (item) => item.questionId !== second.data.questionId,
  );
  await kernel.submitAnswer(third.data.questionId, {
    status: "answered",
    value: false,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const run = await kernel.getRun(runId);
  assert.deepEqual(
    run.questions.map((item) => item.status),
    ["answered", "skipped", "answered"],
  );
  const answers = (await kernel.listHistory(runId)).filter(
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
    source: `export default { kind: "code", async fn(_, context) {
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

test("request failures precede Runs, invalid business input has no Execution, and raw Date cannot reach output parsing", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, loom, start } = await runtimeFixture(t, {
    inputSchema: true,
    requireWorkDir: true,
    useWorkDir: true,
    source: `export const inputSchema = z.object({ prompt: z.string().min(1) });
      export default { kind: "code", fn: () => new Date(), outputSchema: z.date().transform(date => date.toISOString()) };`,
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
  assert.equal(
    (await kernel.listExecutions({ runId: rejected.runId })).entries.length,
    0,
  );
  const invoked = await start({ prompt: "ok" });
  const result = await kernel.waitRun(invoked.runId);
  assert.equal(result.execution.error.details.stage, "raw-output");
  assert.equal(
    (await kernel.listExecutions({ runId: invoked.runId })).entries.length,
    1,
  );
});
