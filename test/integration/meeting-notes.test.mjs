import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rmdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createAgentAdapter } from "../../packages/kernel/dist/executions/agent.js";
import { openRuntime } from "../../packages/kernel/dist/runtime.js";
import { applyRunStateUpdate } from "../../packages/kernel/dist/index.js";

const source = fileURLToPath(
  new URL("../../examples/meeting-notes/", import.meta.url),
);
const cli = fileURLToPath(
  new URL("../../apps/cli/dist/bin.js", import.meta.url),
);
const analysis = {
  valid: true,
  type: "action",
  reason: "The participants agreed on an action.",
};
const minutes = {
  title: "Rollout",
  bullets: ["Start with 10%."],
  sections: [{ heading: "Decisions", points: ["Roll out to 10% first."] }],
};
const passed = { passed: true, issues: [] };
const feedback = {
  passed: false,
  issues: [
    {
      problem: "Missing action",
      basis: "The original assigns an action",
      revision: "Include the action",
    },
  ],
};
const prompt =
  "The team agreed to roll out to 10%. Lee will check progress on Friday.";

test("Meeting Notes builds and runs through the real Kernel using a scripted model", {
  timeout: 60_000,
}, async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-meeting-")),
  );
  let kernel;
  t.after(async () => {
    try {
      await kernel?.close();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
  const project = join(root, "author");
  await mkdir(project);
  for (const entry of [
    "package.json",
    "loom.yaml",
    "README.md",
    "tsconfig.json",
    "src",
    "skills",
  ])
    await cp(join(source, entry), join(project, entry), { recursive: true });
  await mkdir(join(project, "node_modules", "@intloom"), { recursive: true });
  for (const dependency of ["@intloom/loom-sdk", "zod"])
    await symlink(
      await realpath(join(source, "node_modules", dependency)),
      join(project, "node_modules", dependency),
      "junction",
    );
  const details = execFileSync(
    process.execPath,
    [cli, "check", project, "--details"],
    { encoding: "utf8" },
  );
  assert.match(details, /Entry: workflow/);
  assert.match(details, /Permissions: input\.read, storage\.create/);
  execFileSync(process.execPath, [cli, "build", project]);
  let replies = [];
  const calls = [];
  const model = {
    specificationVersion: "v2",
    provider: "offline",
    modelId: "meeting-fixture",
    supportedUrls: {},
    async doGenerate(request) {
      calls.push(request);
      assert.notEqual(request.responseFormat?.type, "json");
      assert.match(JSON.stringify(request.prompt), /matching this JSON Schema/);
      const scripted = replies.shift();
      const reply =
        typeof scripted === "function" ? await scripted(request) : scripted;
      if (reply instanceof Error) throw reply;
      if (!reply) throw new Error("Unexpected model call");
      return {
        finishReason: "stop",
        content: [{ type: "text", text: JSON.stringify(reply) }],
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        warnings: [],
      };
    },
    doStream() {
      throw new Error("Unexpected stream");
    },
  };
  kernel = await openRuntime(
    { dataDir: join(root, "kernel"), env: { TZ: "UTC" } },
    createAgentAdapter(model, "offline/meeting-fixture"),
  );
  const { loom, permissions } = await kernel.loadLocalLoom({
    directory: join(project, "dist"),
  });
  assert.deepEqual(permissions, ["input.read", "storage.create"]);
  const start = (input = { prompt }, options = {}) =>
    kernel.startRun({ loom, input, ...options });
  const executions = async (runId) =>
    (await kernel.listExecutions({ runId })).entries;

  async function checkDelivery(snapshot, result) {
    const { runId } = result;
    const finished = await kernel.getRunState(runId);
    let sawFinalCommitBeforeResult = false;
    for await (const update of kernel.observeRunState(runId, {
      cursor: snapshot.cursor,
      signal: AbortSignal.timeout(10_000),
    })) {
      snapshot = applyRunStateUpdate(snapshot, update);
      if (snapshot.state.workflow?.next === null && !snapshot.state.resultReady)
        sawFinalCommitBeforeResult = true;
      if (snapshot.revision === finished.revision) break;
    }
    assert.ok(sawFinalCommitBeforeResult);
    assert.deepEqual(snapshot, finished);
    assert.deepEqual(snapshot.state.files, result.files);
    assert.deepEqual(await kernel.getRunResult(runId), {
      status: "ready",
      result,
    });
    const facts = [];
    let cursor;
    do {
      const page = await kernel.listRunJournal(runId, { cursor, limit: 20 });
      facts.push(...page.entries);
      cursor = page.nextCursor;
    } while (cursor);
    const commit = facts.find(
      (fact) =>
        fact.type === "step" &&
        fact.action === "committed" &&
        fact.next === null,
    );
    assert.equal(commit.name, snapshot.state.workflow.previous);
    const terminal = facts.at(-1);
    assert.equal(terminal.type, "finished");
    assert.ok(commit.journalId < terminal.journalId);
    assert.deepEqual(
      (await kernel.getRunJournal(terminal.journalId)).data,
      result,
    );
    assert.deepEqual(
      facts.filter((fact) => fact.type === "storage").map((fact) => fact.path),
      result.files.map((file) => file.path),
    );
  }

  await t.test(
    "original text produces bullets and one persistent Markdown file",
    async () => {
      replies = [analysis, minutes, passed];
      const { runId } = await start();
      const snapshot = await kernel.getRunState(runId);
      const result = await kernel.waitRun(runId);
      await checkDelivery(snapshot, result);
      const record = await kernel.getRun(runId);
      assert.deepEqual(result.execution, { status: "succeeded" });
      assert.deepEqual(result.value, { data: "- Start with 10%." });
      const entries = await executions(runId);
      const date = new Intl.DateTimeFormat("en-CA", {
        timeZone: entries[0].metadata.context.runtime.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(record.createdAt));
      assert.equal(basename(result.files[0].path), `${date}-Rollout.md`);
      assert.match(
        await readFile(result.files[0].path, "utf8"),
        /# Rollout[\s\S]*## Decisions/,
      );
      assert.equal(result.files.length, 1);
      assert.equal(record.entryExecutionId, undefined);
      const agents = entries.filter(({ kind }) => kind === "agent");
      assert.equal(agents.length, 3);
      assert.equal(agents[0].completion.agent.usage.totalTokens, 15);
      assert.equal(replies.length, 0);
    },
  );

  await t.test(
    "explicit input and output allow a revision without counting old files",
    async () => {
      const file = join(root, "original.txt");
      const output = join(root, "output");
      await mkdir(output);
      await writeFile(file, prompt);
      await writeFile(join(output, "meeting-notes.md"), "old file");
      const modified = {
        ...minutes,
        bullets: ["Lee will check progress on Friday."],
      };
      replies = [analysis, minutes, feedback, modified, passed];
      const { runId } = await start(
        { files: [file] },
        { workDir: output, inputResources: { files: [file] } },
      );
      const result = await kernel.waitRun(runId);
      assert.deepEqual(result.value, {
        data: "- Lee will check progress on Friday.",
      });
      assert.equal(
        (await executions(runId)).filter(({ kind }) => kind === "agent").length,
        5,
      );
      assert.equal((await kernel.getRun(runId)).interactions.length, 0);
      assert.equal(result.files.length, 1);
      assert.match(
        await readFile(result.files[0].path, "utf8"),
        /Lee will check progress on Friday/,
      );
      assert.equal(
        await readFile(join(output, "meeting-notes.md"), "utf8"),
        "old file",
      );
      replies = [analysis, minutes, passed];
      const repeated = await start(
        { files: [file] },
        { workDir: output, inputResources: { files: [file] } },
      );
      const second = await kernel.waitRun(repeated.runId);
      assert.equal(second.files.length, 1);
      assert.match(second.files[0].path, /-Rollout-2\.md$/);
      assert.match(
        await readFile(result.files[0].path, "utf8"),
        /Lee will check progress on Friday/,
      );
    },
  );

  await t.test(
    "non-meeting and unsuccessful review outcomes have no files",
    async () => {
      for (const [responses, count] of [
        [[{ valid: false, type: null, reason: "Agenda only" }], 1],
        [[analysis, minutes, feedback, minutes, feedback], 5],
      ]) {
        replies = responses;
        const { runId } = await start();
        const snapshot = await kernel.getRunState(runId);
        const result = await kernel.waitRun(runId);
        await checkDelivery(snapshot, result);
        assert.equal(result.execution.status, "succeeded");
        assert.equal(typeof result.value.error, "string");
        assert.deepEqual(result.files, []);
        assert.equal(
          (await executions(runId)).filter(({ kind }) => kind === "agent")
            .length,
          count,
        );
      }
    },
  );

  await t.test(
    "invalid input never invokes an Agent, and a technical failure continues only its Step",
    async () => {
      const startCalls = calls.length;
      const invalid = await start({
        prompt,
        files: [join(root, "original.txt")],
      });
      const rejected = await kernel.waitRun(invalid.runId);
      assert.equal(rejected.execution.error.type, "validation");
      assert.equal((await kernel.getRun(invalid.runId)).workflow, undefined);
      assert.deepEqual(await executions(invalid.runId), []);
      assert.equal(calls.length, startCalls);
      replies = [analysis, { ...minutes, bullets: 42 }];
      const { runId } = await start();
      const failed = await kernel.waitRun(runId);
      assert.equal(failed.execution.error.type, "validation");
      assert.deepEqual(failed.files, []);
      assert.equal((await kernel.getRun(runId)).workflow.next, "draft");
      assert.equal(calls.length, startCalls + 2);
      replies = [minutes, passed];
      await kernel.resumeRun(runId);
      const continued = await kernel.waitRun(runId);
      assert.equal(continued.execution.status, "succeeded");
      assert.equal(calls.length, startCalls + 4);
      assert.equal(
        (await kernel.getRun(runId)).workflow.steps.prepare.data.source,
        prompt,
      );
      assert.deepEqual(
        (await executions(runId))
          .filter(({ kind }) => kind === "agent")
          .map(({ completion }) => completion.result.status),
        ["succeeded", "failed", "succeeded", "succeeded"],
      );
    },
  );

  await t.test(
    "custom business values are not input-file authorization",
    async () => {
      const count = calls.length;
      const path = join(root, "original.txt");
      const { runId } = await start({ files: [path] });
      for await (const event of kernel.observeRun(runId, {
        signal: AbortSignal.timeout(10_000),
      })) {
        if (
          event.type === "interaction" &&
          event.data.kind === "authorization"
        ) {
          assert.deepEqual(event.data.request, {
            kind: "path",
            path,
            operation: "read",
          });
          await kernel.submitAnswer(event.data.id, "deny");
          break;
        }
      }
      const result = await kernel.waitRun(runId);
      assert.equal(result.execution.error.type, "authorization");
      assert.deepEqual(result.files, []);
      assert.equal(calls.length, count);
    },
  );

  await t.test(
    "a write failure retains the approved draft without a file receipt",
    async () => {
      const workDir = join(root, "removed-output");
      await mkdir(workDir);
      replies = [
        analysis,
        minutes,
        async () => {
          await rmdir(workDir);
          return passed;
        },
      ];
      const { runId } = await start({ prompt }, { workDir });
      const result = await kernel.waitRun(runId);
      assert.equal(result.execution.error.details.stage, "storage");
      assert.deepEqual(result.files, []);
      const run = await kernel.getRun(runId);
      assert.equal(run.workflow.next, "save");
      assert.deepEqual(run.workflow.steps.draft.data, minutes);
      assert.equal(run.workflow.steps.review.data.passed, true);
    },
  );

  await t.test(
    "cancelling while a model is waiting does not commit its Step",
    async () => {
      const entered = Promise.withResolvers();
      replies = [
        ({ abortSignal }) =>
          new Promise((_resolve, reject) => {
            abortSignal.addEventListener(
              "abort",
              () => reject(abortSignal.reason),
              { once: true },
            );
            entered.resolve();
          }),
      ];
      const { runId } = await start();
      await Promise.race([
        entered.promise,
        kernel
          .waitRun(runId)
          .then((result) => assert.fail(JSON.stringify(result))),
      ]);
      const active = await kernel.getRun(runId);
      assert.equal(active.phase, "running");
      assert.equal(active.result, undefined);
      assert.equal(active.workflow.current, "analyze");
      assert.deepEqual(Object.keys(active.workflow.steps), ["prepare"]);
      const [, analyst] = await executions(runId);
      assert.equal(analyst.kind, "agent");
      assert.equal(analyst.completion, undefined);

      await kernel.cancelRun(runId);
      const result = await kernel.waitRun(runId);
      assert.equal(result.execution.status, "cancelled");
      assert.deepEqual(result.files, []);
      assert.equal(Object.hasOwn(result, "value"), false);
      const run = await kernel.getRun(runId);
      assert.deepEqual(run.workflow.steps, active.workflow.steps);
      assert.equal(run.workflow.next, "analyze");
      const completed = await kernel.getExecution(analyst.executionId);
      assert.deepEqual(completed.completion.result, result.execution);
      assert.equal(Object.hasOwn(completed.completion, "value"), false);
      const { entries: executionEvents } = await kernel.listEvents(
        analyst.executionId,
      );
      assert.deepEqual(
        executionEvents.map(({ type }) => type),
        ["recorded", "completed"],
      );
      assert.deepEqual(executionEvents[1].data, completed.completion);

      const events = await Array.fromAsync(kernel.observeRun(runId));
      assert.deepEqual(
        events
          .filter(
            ({ type, data }) =>
              (type === "step" && data.name === "analyze") ||
              (type === "execution" &&
                data.executionId === analyst.executionId),
          )
          .map(({ data }) => data.action),
        ["started", "created", "completed", "stopped"],
      );
      assert.equal(events.at(-1).type, "finished");
      assert.deepEqual(events.at(-1).data, result);
    },
  );
});
