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
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createAgentAdapter } from "../../packages/kernel/dist/executions/agent/model.js";
import { openRuntime } from "../../packages/kernel/dist/runtime.js";
import { mergeRunStateUpdate } from "../../packages/kernel/dist/index.js";
import { readLoomOutcome } from "../../packages/loom-sdk/dist/index.js";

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
      await kernel?.stop();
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
  assert.equal(
    execFileSync(process.execPath, [cli, "check", project], {
      encoding: "utf8",
    }).trim(),
    `Checked ${project}`,
  );
  execFileSync(process.execPath, [cli, "build", project]);
  const manifest = JSON.parse(
    await readFile(join(project, "dist/loom.json"), "utf8"),
  );
  assert.equal(manifest.entry.kind, "workflow");
  assert.deepEqual(manifest.permissions, ["input.read", "storage.create"]);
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
  const { loom, permissions, requiredModels, missingModels } =
    await kernel.loadLoom({
      directory: join(project, "dist"),
    });
  assert.deepEqual(permissions, ["input.read", "storage.create"]);
  assert.deepEqual(requiredModels, ["default"]);
  assert.deepEqual(missingModels, ["default"]);
  const start = (input = { prompt }, options = {}) =>
    kernel.startRun({ loom, input, ...options });
  const emptyFile = join(root, "empty-meeting.txt");
  await writeFile(emptyFile, "");
  for (const input of [{ files: [emptyFile] }, { prompt }]) {
    await assert.rejects(start(input), {
      type: "validation",
      details: { missingModels: ["default"] },
    });
  }
  assert.deepEqual((await kernel.listRuns()).entries, []);
  assert.deepEqual((await kernel.listExes()).entries, []);
  await kernel.setGlobalSettings({
    default: { id: "offline/meeting-fixture" },
  });
  const executions = async (runId) =>
    (await kernel.listExes({ runId })).entries;

  async function checkDelivery(snapshot, result) {
    const { runId } = result;
    const finished = await kernel.getRunState(runId);
    let sawFinalCommitBeforeResult = false;
    for await (const { updateState: update } of kernel.subscribeRunState(
      runId,
      {
        cursor: snapshot.cursor,
        signal: AbortSignal.timeout(10_000),
      },
    )) {
      if (!update) continue;
      snapshot = mergeRunStateUpdate(snapshot, update);
      if (
        snapshot.state.workflow?.next === null &&
        snapshot.state.status.kind === "open"
      )
        sawFinalCommitBeforeResult = true;
      if (snapshot.revision === finished.revision) break;
    }
    assert.ok(sawFinalCommitBeforeResult);
    assert.deepEqual(snapshot, finished);
    assert.deepEqual(snapshot.state.files, result.files);
    const { outcome } = await kernel.getRunOutcome(runId);
    assert.deepEqual(outcome.status, { kind: "ended", reason: "completed" });
    assert.deepEqual(outcome.status, finished.state.status);
    assert.deepEqual(
      readLoomOutcome(outcome.value),
      result.value.data ?? result.value.error,
    );
    assert.deepEqual(outcome.files, result.files);
    assert.deepEqual(await kernel.getRunResult(runId), {
      status: "ready",
      result,
    });
    const facts = await kernel.listHistory(runId);
    const commit = facts.find(
      (fact) =>
        fact.type === "step" &&
        fact.action === "committed" &&
        fact.next === null,
    );
    assert.equal(commit.name, snapshot.state.workflow.previous);
    const terminal = facts.at(-1);
    assert.equal(terminal.type, "finished");
    assert.ok(commit.historyId < terminal.historyId);
    assert.deepEqual(
      (await kernel.getHistoryEntry(terminal.historyId)).data,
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
      assert.ok((await kernel.listHistory(runId)).length > 100);
      const record = await kernel.getRun(runId);
      assert.deepEqual(result.execution, { status: "succeeded" });
      assert.equal(result.value.data.summary, "- Start with 10%.");
      const entries = await executions(runId);
      const date = new Intl.DateTimeFormat("en-CA", {
        timeZone: entries[0].metadata.context.runtime.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(record.createdAt));
      assert.equal(basename(result.files[0].path), `${date}-Rollout.md`);
      assert.deepEqual(result.value.data.items, [
        { label: "Minutes", text: "Rollout", path: `${date}-Rollout.md` },
      ]);
      assert.match(
        await readFile(result.files[0].path, "utf8"),
        /# Rollout[\s\S]*## Decisions/,
      );
      assert.equal(result.files.length, 1);
      assert.equal(record.entryExeId, undefined);
      const agents = entries.filter(({ kind }) => kind === "agent");
      assert.equal(agents.length, 3);
      assert.equal(agents[0].completion.agent.usage.totalTokens, 15);
      assert.equal(replies.length, 0);
    },
  );

  await t.test(
    "delivery preserves reviewed text containing Markdown syntax",
    async () => {
      const reviewed = {
        title: "C# migration #",
        bullets: [
          "1. Confirm the rollout.",
          "# Keep the literal heading marker.",
          "- Keep the existing budget.",
          "Use ~~draft~~ as the literal label.",
        ],
        sections: [
          {
            heading: "Decisions ###",
            points: [
              "2) Maya owns the review.",
              "+ Retain the existing scope.",
              "---",
              "Keep <pending> & [owner] unchanged.",
            ],
          },
        ],
      };
      replies = [analysis, reviewed, passed];
      const { runId } = await start();
      const result = await kernel.waitRun(runId);
      assert.equal(result.execution.status, "succeeded");
      assert.equal(
        result.value.data.summary,
        reviewed.bullets.map((text) => `- ${text}`).join("\n"),
      );
      const markdownBullets = [
        "- 1\\. Confirm the rollout.",
        "- \\# Keep the literal heading marker.",
        "- \\- Keep the existing budget.",
        "- Use \\~\\~draft\\~\\~ as the literal label.",
      ].join("\n");
      assert.equal(result.files.length, 1);
      assert.equal(
        await readFile(result.files[0].path, "utf8"),
        [
          "# C\\# migration \\#",
          "",
          markdownBullets,
          "",
          "## Decisions \\#\\#\\#",
          "",
          "- 2\\) Maya owns the review.",
          "- \\+ Retain the existing scope.",
          "- \\-\\-\\-",
          "- Keep &lt;pending\\> &amp; \\[owner\\] unchanged.",
          "",
        ].join("\n"),
      );
      assert.deepEqual(
        (await kernel.getRun(runId)).workflow.steps.draft.data,
        reviewed,
      );
    },
  );

  await t.test(
    "explicit input and output allow a revision without counting old files",
    async () => {
      const file = join(root, "original.txt");
      const output = join(root, "output");
      await mkdir(output);
      const original = `\n${prompt}\n`;
      await writeFile(file, original);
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
      assert.equal(
        result.value.data.summary,
        "- Lee will check progress on Friday.",
      );
      assert.equal(
        (await executions(runId)).filter(({ kind }) => kind === "agent").length,
        5,
      );
      const run = await kernel.getRun(runId);
      assert.equal(run.workflow.steps.prepare.data.source, original);
      assert.equal(run.questions.length, 0);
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
      assert.equal(
        join(output, second.value.data.items[0].path),
        second.files[0].path,
      );
      assert.match(
        await readFile(result.files[0].path, "utf8"),
        /Lee will check progress on Friday/,
      );
    },
  );

  await t.test(
    "blank source files stop at prepare without calling the model",
    async () => {
      const startCalls = calls.length;
      for (const content of ["", " \t\n\u3000"]) {
        await writeFile(emptyFile, content);
        const { runId } = await start({ files: [emptyFile] });
        const result = await kernel.waitRun(runId);
        assert.equal(result.execution.status, "succeeded");
        const { outcome } = await kernel.getRunOutcome(runId);
        assert.equal(
          readLoomOutcome(outcome.value).summary,
          "The selected file contains no meeting text.",
        );
        assert.deepEqual(outcome.status, {
          kind: "ended",
          reason: "completed",
        });
        assert.deepEqual(result.files, []);
        assert.equal((await kernel.getRun(runId)).workflow.previous, "prepare");
        assert.deepEqual(
          (await executions(runId)).map((exe) => exe.kind),
          ["code"],
        );
      }
      assert.equal(calls.length, startCalls);
    },
  );

  await t.test(
    "non-meeting material and failed rechecks return their reasons without files",
    async () => {
      const recheck = {
        passed: false,
        issues: [
          {
            problem: "Missing owner",
            basis: "Lee volunteered",
            revision: "Name Lee",
          },
          {
            problem: "Missing deadline",
            basis: "The check is due on Friday",
            revision: "Include Friday",
          },
        ],
      };
      for (const [responses, expectedError] of [
        [[{ valid: false, type: null, reason: "Agenda only" }], "Agenda only"],
        [
          [analysis, minutes, feedback, minutes, recheck],
          "The revised minutes did not pass review.",
        ],
      ]) {
        replies = [...responses];
        const startCalls = calls.length;
        const { runId } = await start();
        const snapshot = await kernel.getRunState(runId);
        const result = await kernel.waitRun(runId);
        await checkDelivery(snapshot, result);
        assert.equal(result.execution.status, "succeeded");
        assert.equal(result.value.error.summary, expectedError);
        if (responses.length > 1)
          assert.deepEqual(result.value.error.items, [
            { label: "Missing owner", text: "Name Lee" },
            { label: "Missing deadline", text: "Include Friday" },
          ]);
        assert.deepEqual(result.files, []);
        assert.equal(calls.length - startCalls, responses.length);
        assert.equal(
          (await executions(runId)).filter(({ kind }) => kind === "agent")
            .length,
          responses.length,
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
    "a custom input may read a file without an authorization question",
    async () => {
      replies = [analysis, minutes, passed];
      const { runId } = await start({ files: [join(root, "original.txt")] });
      assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
      assert.deepEqual((await kernel.getRun(runId)).questions, []);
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
      assert.equal(result.execution.error.type, "execution");
      assert.equal(dirname(result.execution.error.details.path), workDir);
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
      const completed = await kernel.getExe(analyst.exeId);
      assert.deepEqual(completed.completion.result, result.execution);
      assert.equal(Object.hasOwn(completed.completion, "value"), false);
      const events = await kernel.listHistory(runId);
      assert.deepEqual(
        events
          .filter(
            (data) =>
              (data.type === "step" && data.name === "analyze") ||
              (data.type === "exe" && data.exeId === analyst.exeId),
          )
          .map((data) => data.action),
        ["started", "created", "completed", "stopped"],
      );
      assert.equal(events.at(-1).type, "finished");
      assert.deepEqual(
        (await kernel.getHistoryEntry(events.at(-1).historyId)).data,
        result,
      );
    },
  );
});
