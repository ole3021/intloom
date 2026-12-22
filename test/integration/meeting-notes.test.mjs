import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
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
  sections: [
    {
      heading: "Decisions",
      points: ["Roll out to 10% first. Keep <pending> & [owner] unchanged."],
    },
  ],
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
    "main.ts",
    "agents",
    "codes",
    "schemas",
    "src",
    "skills",
  ])
    await cp(join(source, entry), join(project, entry), { recursive: true });
  await mkdir(join(project, "node_modules", "@intloom"), { recursive: true });
  await symlink(
    await realpath(join(source, "node_modules/@intloom/loom-sdk")),
    join(project, "node_modules/@intloom/loom-sdk"),
    "junction",
  );
  const { result: build } = JSON.parse(
    execFileSync(process.execPath, [cli, "dev", "build", project, "--json"], {
      encoding: "utf8",
    }),
  );
  assert.equal(build.built, true);
  let replies = [];
  const calls = [];
  t.beforeEach(() => {
    calls.length = 0;
    replies = [];
  });
  t.afterEach(() => assert.equal(replies.length, 0, "Unused model replies"));
  const model = {
    specificationVersion: "v2",
    provider: "offline",
    modelId: "meeting-fixture",
    supportedUrls: {},
    async doGenerate(request) {
      const user = request.prompt.find(({ role }) => role === "user");
      const text = user.content[0].text;
      calls.push(text.startsWith("Correct only") ? text : JSON.parse(text));
      assert.notEqual(request.responseFormat?.type, "json");
      assert.match(JSON.stringify(request.prompt), /matching this JSON Schema/);
      const scripted = replies.shift();
      const reply =
        typeof scripted === "function" ? await scripted(request) : scripted;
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
      directory: build.outputDir,
    });
  assert.deepEqual(permissions, ["input.read", "storage.create"]);
  assert.deepEqual(requiredModels, ["reasoning", "default"]);
  assert.deepEqual(missingModels, requiredModels);
  const start = (input = { prompt }, options = {}) =>
    kernel.startRun({ loom, input, ...options });
  const emptyFile = join(root, "empty-meeting.txt");
  await writeFile(emptyFile, "");
  for (const input of [{ files: [emptyFile] }, { prompt }]) {
    await assert.rejects(start(input), {
      type: "validation",
      details: { missingModels: requiredModels },
    });
  }
  assert.deepEqual((await kernel.listRuns()).entries, []);
  assert.deepEqual((await kernel.listExes()).entries, []);
  await kernel.setGlobalSettings({
    default: { id: "offline/meeting-fixture" },
    reasoning: { id: "offline/meeting-fixture" },
  });
  const executions = async (runId) =>
    (await kernel.listExes({ runId })).entries;

  await t.test(
    "a loopback Provider receives the effort previewed for each reuse of the writer and reviewer",
    async (t) => {
      const requests = [];
      const server = createServer(async (req, res) => {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        requests.push([body.model, body.reasoning_effort]);
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            model: body.model,
            reasoning_effort: body.reasoning_effort ?? "medium",
            usage: {
              completion_tokens_details: {
                reasoning_tokens: requests.length - 1,
              },
            },
            choices: [
              {
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify(replies.shift()),
                },
              },
            ],
          }),
        );
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(() => server.close());
      const host = await openRuntime({ dataDir: join(root, "provider") });
      t.after(() => host.stop());
      const instance = { type: "openai_compatible", instance: "meeting" };
      const parameters = {
        reasoningEffort: { choices: ["low", "medium", "high"] },
      };
      await host.providers.saveProvider({
        ...instance,
        create: true,
        config: {
          baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
          authMethod: "none",
          models: { analysis: { parameters }, text: { parameters } },
        },
      });
      const settings = {
        reasoning: { ...instance, model: "analysis" },
        default: { ...instance, model: "text" },
      };
      await host.setGlobalSettings(settings);
      const models = ["analysis", "text", "analysis", "text", "analysis"];
      const steps = ["analyze", "draft", "review", "revise", "recheck"];
      async function verify(options, expected) {
        const { loom, effortPlan } = await host.loadLoom({
          directory: build.outputDir,
          ...options,
        });
        assert.deepEqual(
          effortPlan.map((row) => row.step),
          steps,
        );
        assert.deepEqual(
          effortPlan.map((row) => row.effective.value),
          expected,
        );
        replies = [analysis, minutes, feedback, minutes, passed];
        requests.length = 0;
        const { runId } = await host.startRun({
          loom,
          input: { prompt },
          ...options,
        });
        const result = await host.waitRun(runId);
        assert.equal(
          result.execution.status,
          "succeeded",
          JSON.stringify(result.execution),
        );
        assert.equal(result.files.length, 1);
        assert.deepEqual(
          requests,
          models.map((model, index) => [model, expected[index]]),
        );
        const receipts = (await host.listHistory(runId)).filter(
          (row) => row.type === "agent-receipt",
        );
        assert.deepEqual(
          receipts.map((row) => row.effort),
          effortPlan.map((p) => ({
            ...p,
            ...(p.effective.value && { requested: p.effective.value }),
            reported: p.effective.value ?? "medium",
          })),
        );
        assert.deepEqual(
          receipts.map((row) => row.usage.reasoningTokens),
          [0, 1, 2, 3, 4],
        );
        assert.deepEqual(
          receipts.map((row) => row.modelRef.options?.reasoningEffort),
          expected,
        );
      }
      await verify({}, ["low", undefined, "medium", "medium", "high"]);
      const saved = {
        ...settings,
        reasoning: {
          ...settings.reasoning,
          options: { reasoningEffort: "medium" },
        },
      };
      await host.setGlobalSettings(saved);
      await verify(
        {
          reasoningEffort: {
            all: { mode: "fixed", value: "low" },
            steps: { recheck: { mode: "fixed", value: "high" } },
          },
        },
        ["low", "low", "low", "low", "high"],
      );
      assert.deepEqual(await host.getGlobalSettings(), saved);
      const next = await host.loadLoom({ directory: build.outputDir });
      assert.deepEqual(
        next.effortPlan.map((row) => row.effective.value),
        ["medium", undefined, "medium", "medium", "medium"],
      );
    },
  );

  async function checkDelivery() {
    const { runId } = await start();
    let snapshot = await kernel.getRunState(runId);
    const result = await kernel.waitRun(runId);
    assert.deepEqual(result.execution, { status: "succeeded" });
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
    return { runId, result, facts };
  }

  await t.test(
    "reviewed text produces a summary and Markdown file",
    async () => {
      replies = [analysis, minutes, passed];
      const { runId, result, facts } = await checkDelivery();
      assert.ok(facts.length > 100);
      assert.deepEqual(
        facts
          .filter(
            ({ boundary, status }) =>
              status === "started" &&
              ["entry.input.schema", "step.input.schema"].includes(boundary),
          )
          .map(({ boundary }) => boundary),
        ["entry.input.schema"],
      );
      const record = await kernel.getRun(runId);
      assert.equal(result.value.data.summary, "- Start with 10%.");
      assert.deepEqual(result.value.data.data, {
        delivered: true,
        reason: "delivered",
      });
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
        /# Rollout[\s\S]*## Decisions[\s\S]*Keep &lt;pending\\> &amp; \\\[owner\\\]/,
      );
      assert.equal(result.files.length, 1);
      assert.deepEqual(record.workflow.steps.draft.data, minutes);
      assert.equal(record.entryExeId, undefined);
      const agents = entries.filter(({ kind }) => kind === "agent");
      assert.equal(agents.length, 3);
      assert.equal(agents[0].completion.agent.usage.totalTokens, 15);
    },
  );

  await t.test("a revision preserves existing files", async () => {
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
    const submit = () =>
      start(
        { files: [file] },
        { workDir: output, inputResources: { files: [file] } },
      );
    const { runId } = await submit();
    const result = await kernel.waitRun(runId);
    assert.equal(
      result.value.data.summary,
      "- Lee will check progress on Friday.",
    );
    assert.deepEqual(result.value.data.data, {
      delivered: true,
      reason: "delivered",
    });
    assert.equal(
      (await executions(runId)).filter(({ kind }) => kind === "agent").length,
      5,
    );
    const run = await kernel.getRun(runId);
    assert.equal(run.workflow.steps.prepare.data.source, original);
    assert.deepEqual(calls, [
      { source: original },
      { source: original, type: analysis.type },
      { source: original, draft: minutes },
      {
        source: original,
        type: analysis.type,
        priorDraft: minutes,
        issues: feedback.issues,
      },
      { source: original, draft: modified },
    ]);
    assert.equal(run.questions.length, 0);
    assert.equal(result.files.length, 1);
    const revised = await readFile(result.files[0].path, "utf8");
    assert.match(revised, /Lee will check progress on Friday/);
    assert.equal(
      await readFile(join(output, "meeting-notes.md"), "utf8"),
      "old file",
    );
    replies = [analysis, minutes, passed];
    const repeated = await submit();
    const second = await kernel.waitRun(repeated.runId);
    assert.equal(second.files.length, 1);
    assert.match(second.files[0].path, /-Rollout-2\.md$/);
    assert.equal(
      join(output, second.value.data.items[0].path),
      second.files[0].path,
    );
    assert.equal(await readFile(result.files[0].path, "utf8"), revised);
  });

  await t.test("blank files stop before analysis", async () => {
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
      assert.deepEqual(readLoomOutcome(outcome.value).data, {
        delivered: false,
        reason: "empty_input",
      });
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
    assert.equal(calls.length, 0);
  });

  await t.test("business refusals explain why no file was saved", async () => {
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
    for (const [responses, expectedError, reason] of [
      [
        [{ valid: false, type: null, reason: "Agenda only" }],
        "Agenda only",
        "not_meeting",
      ],
      [
        [analysis, minutes, feedback, minutes, recheck],
        "The revised minutes did not pass review.",
        "review_failed",
      ],
    ]) {
      replies = [...responses];
      const startCalls = calls.length;
      const { runId, result } = await checkDelivery();
      assert.equal(result.value.error.summary, expectedError);
      assert.deepEqual(result.value.error.data, { delivered: false, reason });
      if (responses.length > 1)
        assert.deepEqual(result.value.error.items, [
          { label: "Missing owner", text: "Name Lee" },
          { label: "Missing deadline", text: "Include Friday" },
        ]);
      assert.deepEqual(result.files, []);
      assert.equal(calls.length - startCalls, responses.length);
      assert.equal(
        (await executions(runId)).filter(({ kind }) => kind === "agent").length,
        responses.length,
      );
    }
  });

  await t.test("invalid input starts no Agent", async () => {
    const invalid = await start({ prompt, files: [emptyFile] });
    const rejected = await kernel.waitRun(invalid.runId);
    assert.equal(rejected.execution.error.type, "validation");
    assert.equal((await kernel.getRun(invalid.runId)).workflow, undefined);
    assert.deepEqual(await executions(invalid.runId), []);
    assert.equal(calls.length, 0);
  });
  await t.test("resume retries only the failed draft", async () => {
    replies = [
      analysis,
      { ...minutes, bullets: 42 },
      { ...minutes, bullets: 42 },
    ];
    const { runId } = await start();
    const failed = await kernel.waitRun(runId);
    assert.equal(failed.execution.error.type, "validation");
    assert.deepEqual(failed.files, []);
    assert.equal((await kernel.getRun(runId)).workflow.next, "draft");
    assert.equal(calls.length, 3);
    replies = [minutes, passed];
    await kernel.resumeRun(runId);
    const continued = await kernel.waitRun(runId);
    assert.equal(continued.execution.status, "succeeded");
    assert.equal(calls.length, 5);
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
  });

  await t.test("a file input needs no extra prompt", async () => {
    const file = join(root, "custom.txt");
    await writeFile(file, prompt);
    replies = [analysis, minutes, passed];
    const { runId } = await start({ files: [file] });
    assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
    assert.deepEqual((await kernel.getRun(runId)).questions, []);
  });

  await t.test("a failed save keeps the draft without a receipt", async () => {
    const workDir = join(root, "removed-output");
    await mkdir(workDir);
    replies = [
      analysis,
      minutes,
      async () => {
        await rmdir(workDir);
        await writeFile(workDir, "a file blocks the output directory");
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
  });

  await t.test("cancellation leaves analysis uncommitted", async () => {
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
  });
});
