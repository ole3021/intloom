import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { cp, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { LoomError } from "../dist/index.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { getRuntimeInfo } from "../src/executions/runtime-info.ts";

test("Code receives the converted default input; adapter failures identify the package export", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    mapInput: true,
    source: `export async function adapt({prompt}) {
      if (this !== undefined) throw new Error("Unexpected adapter receiver");
      if (prompt === "fail") throw new Error("bad request");
      return prompt.length;
    }
    export default {kind:"code", fn:value=>value};`,
  });
  const { runId } = await start({ prompt: "hello" });
  assert.equal((await kernel.waitRun(runId)).value, 5);
  const failed = await start({ prompt: "fail" });
  const error = (await kernel.waitRun(failed.runId)).execution.error;
  assert.match(error.message, /mapInput.*main\.js#adapt/);
  assert.equal(
    (await kernel.listExecutions({ runId: failed.runId })).entries.length,
    0,
  );
});

test("an input without a JSON Schema view can still load and run", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, directory } = await runtimeFixture(t, {
    inputSchema: true,
    source: `export const inputSchema = z.custom(value => typeof value === "string");
      export default { kind: "code", fn: (value) => value };`,
  });
  assert.deepEqual((await kernel.resolveLoom({ directory })).input, {
    kind: "custom",
  });
  const { runId } = await start("user input");
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  assert.equal(
    (await kernel.listExecutions({ runId })).entries[0].completion.value,
    "user input",
  );
});

test("local inspection projects accepted input, and one Kernel wrapper parses before and after the Code invocation", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, directory } = await runtimeFixture(t, {
    inputSchema: true,
    source: `let inputs = 0;
      let outputs = 0;
      export const inputSchema = z.object({ nickname: z.string().describe("A nickname.") })
        .transform(async (value) => { if (++inputs !== 1) throw new Error("input ran twice"); return value.nickname.trim(); });
      export default {
        inputSchema: z.string().refine(() => { throw new Error("Code default has to be skipped for public calls"); }),
        kind: "code", fn: (nickname) => "Hello " + nickname,
        outputSchema: z.string().transform(async (text) => { if (++outputs !== 1) throw new Error("output ran twice"); return text + "!"; }),
      };`,
  });
  const loaded = await kernel.resolveLoom({ directory });
  assert.equal(loaded.loom.source, "local-build");
  assert.equal(loaded.input.kind, "custom");
  assert.deepEqual(loaded.input.schema.required, ["nickname"]);
  assert.equal(
    loaded.input.schema.properties.nickname.description,
    "A nickname.",
  );
  assert.equal((await kernel.listRuns()).entries.length, 0);
  assert.equal((await kernel.listExecutions()).entries.length, 0);
  const { runId } = await start({ nickname: " Ada " });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const record = await kernel.getRun(runId);
  assert.deepEqual(record.input, { nickname: " Ada " });
  const entry = await kernel.getExecution(record.entryExecutionId);
  assert.equal(entry.input, "Ada");
  assert.equal(entry.completion.value, "Hello Ada!");
});

test("errors distinguish schema issues, thrown callbacks and rejected output", {
  timeout: 20_000,
}, async (t) => {
  const original = new Error("cause");
  const error = new LoomError("validation", "input", {
    cause: original,
    details: { stage: "input" },
    info: "Fix the input",
  });
  assert.ok(error instanceof Error);
  assert.equal(error.cause, original);
  const { kernel, start } = await runtimeFixture(t, {
    inputSchema: true,
    source: `export const inputSchema = z.string().min(1, { error: "Source text is required." }).refine(async (value) => {
      if (value === "throw") throw new Error("refinement raised"); return true;
    });
    export default { kind: "code", fn: (value) => value, outputSchema: z.literal("accepted") };`,
  });
  for (const [input, type, stage] of [
    ["", "validation", "input"],
    ["throw", "execution", "input"],
    ["other", "validation", "output"],
  ]) {
    const { runId } = await start(input);
    const failure = (await kernel.waitRun(runId)).execution.error;
    assert.equal(failure.type, type);
    assert.equal(failure.details.stage, stage);
    assert.equal(
      (await kernel.listExecutions({ runId })).entries.length,
      stage === "input" ? 0 : 1,
    );
    if (type === "validation") {
      assert.equal(typeof failure.info, "string");
      assert.ok(failure.details.issues.every((issue) => !("input" in issue)));
      if (stage === "input")
        assert.equal(
          failure.details.issues[0].message,
          "Source text is required.",
        );
    } else assert.equal(failure.cause.message, "refinement raised");
  }
});

test("Kernel context runtime and early Execution metadata distinguish the host from Code", {
  timeout: 20_000,
}, async (t) => {
  const host = getRuntimeInfo();
  const locale = host.locale.startsWith("fr") ? "en-US" : "fr-FR";
  const localeSetting = locale === "en-US" ? "en_US.UTF-8" : "fr_FR.UTF-8";
  const timeZone = host.timeZone === "UTC" ? "Asia/Tokyo" : "UTC";
  const { kernel, start } = await runtimeFixture(t, {
    runtime: {
      env: { LANG: localeSetting, LC_ALL: localeSetting, TZ: timeZone },
    },
    source: `export default { kind: "code", async fn(_, context) {
      const runtime = context.runtime;
      const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
      const actual = { locale, timeZone, platform: process.platform, arch: process.arch, nodeVersion: process.versions.node };
      await context.user.ask({ question: "Inspect metadata", mode: "confirm" });
      process.env.TZ = timeZone === "UTC" ? "Asia/Tokyo" : "UTC";
      return { runtime: context.runtime, actual, same: context.runtime === runtime, frozen: Object.isFrozen(runtime) };
    } };`,
  });
  const { runId } = await start();
  const question = await interaction(kernel, runId);
  const [started] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(started.completion, undefined);
  assert.deepEqual(started.metadata.context.runtime, host);
  assert.equal(started.metadata.runtime.locale, locale);
  assert.equal(started.metadata.runtime.timeZone, timeZone);
  assert.deepEqual(Object.keys(started.metadata.context).sort(), [
    "kernel",
    "loom",
    "runtime",
  ]);
  await kernel.submitAnswer(question.data.questionId, {
    status: "answered",
    value: true,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const completed = await kernel.getExecution(started.executionId);
  const value = completed.completion.value;
  assert.deepEqual(completed.metadata, started.metadata);
  assert.deepEqual(value.runtime, host);
  assert.deepEqual(value.actual, completed.metadata.runtime);
  assert.equal(value.same, true);
  assert.equal(value.frozen, true);
});

test("cancellation stops a pending Schema in preparing or running without a late result", {
  timeout: 20_000,
}, async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const { kernel, start } = await runtimeFixture(t, {
    inputSchema: true,
    runtime: { cancellationGraceMs: 100 },
    source: `const origin = "http://127.0.0.1:${server.address().port}";
      export const inputSchema = z.string().refine(async (value) => { if (value === "input") await fetch(origin + "/input"); return true; });
      export default { kind: "code", async fn(value, ctx) {
        if (value === "answer") {
          await ctx.user.ask({mode:"confirm", question:"Continue?", schema:z.boolean().refine(async () => {
            await fetch(origin + "/answer"); return true;
          })});
          await ctx.fs.write({deliver:true,path:"late.txt", content:"accepted"});
        }
        return value;
      }, outputSchema: z.string().refine(async () => { await fetch(origin + "/output"); return true; }) };`,
  });
  for (const [stage, phase, executionCount] of [
    ["input", "preparing", 0],
    ["output", "running", 1],
    ["answer", "running", 1],
  ]) {
    const entered = once(server, "request", {
      signal: AbortSignal.timeout(10_000),
    });
    const { runId } = await start(stage);
    let submission;
    if (stage === "answer") {
      const {
        data: { questionId },
      } = await interaction(kernel, runId);
      submission = assert.rejects(
        kernel.submitAnswer(questionId, { status: "answered", value: true }),
      );
    }
    const [request, response] = await entered;
    assert.equal(request.url, `/${stage}`);
    assert.equal((await kernel.getRun(runId)).phase, phase);
    await kernel.cancelRun(runId, "stop Schema");
    response.end();
    await submission;
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "cancelled");
    assert.deepEqual(result.files, []);
    assert.ok(
      !(await kernel.listHistory(runId)).some(
        (entry) => entry.type === "answer",
      ),
    );
    const calls = (await kernel.listExecutions({ runId })).entries;
    assert.equal(calls.length, executionCount);
    assert.ok(
      calls.every(
        ({ completion }) =>
          completion.result.status === "cancelled" && !("value" in completion),
      ),
    );
    assert.deepEqual((await kernel.getRun(runId)).processes, []);
  }
});

test("void, null, false, zero and empty text remain distinguishable", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    inputSchema: true,
    source: `export const inputSchema = z.json(); export default { kind: "code", fn(input) { if (input !== "void") return input; } };`,
  });
  for (const input of ["void", null, false, 0, ""]) {
    const { runId } = await start(input);
    assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
    const completion = (await kernel.listExecutions({ runId })).entries[0]
      .completion;
    if (input === "void")
      assert.equal(Object.hasOwn(completion, "value"), false);
    else assert.equal(completion.value, input);
  }
});

test("a local Code reuses Loom-scoped storage across rebuilds without mixing build directories", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, root, directory, loom } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(_, context) {
      const count = (await context.storage.get("count", { scope: "loom" }) ?? 0) + 1;
      await context.storage.set("count", count, { scope: "loom" });
      return { code: "original", count };
    } };`,
  });
  const copy = join(root, "copy");
  await cp(directory, copy, { recursive: true, verbatimSymlinks: true });
  const alias = join(root, "alias");
  await symlink(directory, alias, "dir");
  const second = (await kernel.resolveLoom({ directory: copy })).loom;
  async function run(reference) {
    const { runId } = await kernel.startRun({ loom: reference, input: {} });
    assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
    return (await kernel.listExecutions({ runId })).entries[0].completion.value;
  }
  assert.deepEqual((await kernel.resolveLoom({ directory: alias })).loom, loom);
  assert.deepEqual(await run(loom), { code: "original", count: 1 });
  const main = join(directory, "main.js");
  await writeFile(
    main,
    (await readFile(main, "utf8")).replace('"original"', '"rebuilt"'),
  );
  await assert.rejects(run(loom), { type: "load" });
  await seal(directory);
  await assert.rejects(run(loom), /has changed/);
  const rebuilt = await kernel.resolveLoom({ directory });
  assert.notEqual(rebuilt.loom.buildId, loom.buildId);
  assert.deepEqual(await run(rebuilt.loom), { code: "rebuilt", count: 2 });
  assert.deepEqual(await run(second), { code: "original", count: 1 });
});
