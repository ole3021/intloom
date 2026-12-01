import assert from "node:assert/strict";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyRunStateUpdate,
  openKernel,
  runResultSchema,
} from "@intloom/kernel";
import { assertEntryRecords } from "./entry-records.mjs";

const root = await realpath(process.cwd());
const directory = (name) =>
  dirname(
    fileURLToPath(import.meta.resolve(`@intloom-example/${name}/loom.json`)),
  );
const kernelModule = import.meta.resolve("@intloom/kernel");
const { version } = JSON.parse(
  await readFile(new URL("../package.json", kernelModule), "utf8"),
);
const hello = await openKernel({ dataDir: join(root, "hello-data") });
try {
  const { loom, input } = await hello.loadLocalLoom({
    directory: directory("hello-loom"),
  });
  assert.equal(loom.version, version);
  assert.equal(input.schema.properties.nickname.type, "string");
  assert.equal(input.schema.properties.nickname.maxLength, 50);
  const invalid = await hello.startRun({ loom, input: { nickname: " " } });
  const rejected = await hello.waitRun(invalid.runId);
  assert.equal(rejected.execution.error.type, "validation");
  assert.equal((await hello.getRun(invalid.runId)).entryExecutionId, undefined);
  assert.deepEqual(
    (await hello.listExecutions({ runId: invalid.runId })).entries,
    [],
  );

  const { runId } = await hello.startRun({
    loom,
    input: { nickname: " Ada " },
  });
  let snapshot = await hello.getRunState(runId);
  const result = runResultSchema.parse(await hello.waitRun(runId));
  assert.deepEqual(await hello.getRunResult(runId), {
    status: "ready",
    result,
  });
  const journal = await hello.listRunJournal(runId);
  const summaries = await hello.listRuns({ phase: "finished", limit: 1 });
  const second = await hello.listRuns({
    phase: "finished",
    cursor: summaries.nextCursor,
    limit: 1,
  });
  const [summary] = second.entries;
  assert.equal(summary.runId, runId);
  assert.equal(summary.conclusion, "succeeded");
  assert.deepEqual(
    Object.keys(summary).sort(),
    [
      "runId",
      "loom",
      "entryKind",
      "phase",
      "createdAt",
      "updatedAt",
      "conclusion",
    ].sort(),
  );
  assert.ok(!JSON.stringify(second).includes("Ada"));
  assert.ok(!JSON.stringify(journal).includes("Ada"));
  const finished = journal.entries.find((entry) => entry.type === "finished");
  assert.deepEqual(
    (await hello.getRunJournal(finished.journalId)).data,
    result,
  );
  if (!snapshot.state.resultReady) {
    for await (const update of hello.observeRunState(runId, {
      cursor: snapshot.cursor,
    })) {
      snapshot = applyRunStateUpdate(snapshot, update);
      if (snapshot.state.resultReady) break;
    }
  }
  assert.deepEqual(snapshot, await hello.getRunState(runId));
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.equal(result.outputs.status, "none");
  assert.deepEqual(result.files, []);
  assert.deepEqual((await hello.getRun(runId)).input, { nickname: " Ada " });
  const execution = await assertEntryRecords(hello, "code", result);
  assert.deepEqual(execution.input, { nickname: "Ada" });
  assert.equal(
    execution.metadata.context.runtime.nodeVersion,
    process.versions.node,
  );
  assert.equal(execution.metadata.runtime.nodeVersion, process.versions.node);
  assert.equal(execution.metadata.context.kernel.version, version);
  assert.equal(execution.metadata.context.loom.name, loom.name);
  const { entries: events } = await hello.listEvents(execution.executionId);
  assert.deepEqual(
    events.map(({ type }) => type),
    ["recorded", "completed"],
  );
  assert.deepEqual(events[1].data, execution.completion);
  assert.ok(result.value.includes("Ada"));
  assert.ok(result.value.includes(`Hello Loom: ${version}`));
} finally {
  await hello.close();
}

// Exercise the installed adapter and worker with an offline provider at the host boundary.
const { createAgentAdapter } = await import(
  new URL("./executions/agent.js", kernelModule)
);
const { openRuntime } = await import(new URL("./runtime.js", kernelModule));
const tripName = "@intloom-example/trip-planner-simple";
const tripPrompt = "Two ideas for Suzhou.";
const tripText = "Morning: a garden. Afternoon: a gallery.";
let tripCalls = 0;
const planner = await openRuntime(
  {
    dataDir: join(root, "planner-data"),
    globalModulesDir: join(root, "node_modules"),
  },
  createAgentAdapter(
    {
      specificationVersion: "v2",
      provider: "offline",
      modelId: "archived-trip-fixture",
      supportedUrls: {},
      async doGenerate(request) {
        tripCalls++;
        assert.notEqual(request.responseFormat?.type, "json");
        assert.ok(JSON.stringify(request.prompt).includes(tripPrompt));
        return {
          finishReason: "stop",
          content: [{ type: "text", text: tripText }],
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
          warnings: [],
        };
      },
      doStream() {
        throw new Error("Unexpected stream");
      },
    },
    "offline/archived-trip-fixture",
  ),
);
try {
  const [, , localBuild] = process.argv;
  assert.ok(localBuild);
  assert.equal(
    (await planner.listLooms()).find(
      ({ packageName }) => packageName === tripName,
    )?.status,
    "available",
  );
  const local = await planner.loadLocalLoom({ directory: localBuild });
  const installed = await planner.loadLoom({ name: tripName });
  assert.equal(tripCalls, 0);
  assert.equal(local.loom.source, "local-build");
  assert.equal(installed.loom.source, "npm-global");
  const invalid = await planner.startRun({
    loom: local.loom,
    input: { prompt: "   " },
  });
  assert.equal(
    (await planner.waitRun(invalid.runId)).execution.error.type,
    "validation",
  );
  assert.deepEqual(
    (await planner.listExecutions({ runId: invalid.runId })).entries,
    [],
  );
  assert.equal(tripCalls, 0);
  for (const { loom, input, permissions } of [local, installed]) {
    assert.equal(input.schema.properties.prompt.type, "string");
    assert.deepEqual(permissions, []);
    const { runId } = await planner.startRun({
      loom,
      input: { prompt: ` ${tripPrompt} ` },
    });
    const result = runResultSchema.parse(await planner.waitRun(runId));
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    assert.deepEqual(result.value, { data: tripText });
    assert.deepEqual(result.files, []);
    const execution = await assertEntryRecords(planner, "agent", result);
    assert.deepEqual(execution.input, { prompt: tripPrompt });
    assert.equal(execution.completion.agent.usage.totalTokens, 15);
    assert.equal(execution.toolCalls, undefined);
    const { entries: events } = await planner.listEvents(execution.executionId);
    assert.deepEqual(
      events.map(({ type }) => type),
      ["recorded", "completed"],
    );
  }
  assert.equal(tripCalls, 2);
} finally {
  await planner.close();
}

const responses = [
  { valid: true, type: "action", reason: "The team assigned a follow-up." },
  {
    title: "Archive review",
    bullets: ["Confirm the rollout on Friday."],
    sections: [
      {
        heading: "Actions",
        points: ["Ada will confirm the rollout on Friday."],
      },
    ],
  },
  { passed: true, issues: [] },
];
const provider = {
  specificationVersion: "v2",
  provider: "offline",
  modelId: "archived-meeting-fixture",
  supportedUrls: {},
  async doGenerate(request) {
    assert.notEqual(request.responseFormat?.type, "json");
    assert.match(JSON.stringify(request.prompt), /matching this JSON Schema/);
    const result = responses.shift();
    assert.ok(result, "unexpected Agent call");
    return {
      finishReason: "stop",
      content: [{ type: "text", text: JSON.stringify(result) }],
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      warnings: [],
    };
  },
  doStream() {
    throw new Error("Unexpected stream");
  },
};
const meeting = await openRuntime(
  { dataDir: join(root, "meeting-data"), env: { TZ: "UTC" } },
  createAgentAdapter(provider, "offline/archived-meeting-fixture"),
);
try {
  const { loom, permissions } = await meeting.loadLocalLoom({
    directory: directory("meeting-notes"),
  });
  assert.equal(loom.version, version);
  assert.deepEqual(permissions, ["input.read", "storage.create"]);
  const path = join(root, "original.txt");
  const workDir = join(root, "minutes");
  await writeFile(
    path,
    "The team agreed that Ada will confirm the rollout on Friday.",
  );
  await mkdir(workDir);
  await writeFile(join(workDir, "previous.md"), "A previous file");
  const { runId } = await meeting.startRun({
    loom,
    input: { files: [path] },
    inputResources: { files: [path] },
    workDir,
  });
  const result = runResultSchema.parse(await meeting.waitRun(runId));
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, { data: "- Confirm the rollout on Friday." });
  const run = await meeting.getRun(runId);
  assert.equal(run.entryKind, "workflow");
  assert.equal(run.entryExecutionId, undefined);
  assert.equal(run.phase, "finished");
  assert.deepEqual(run.result, result);
  assert.equal(run.interactions.length, 0);
  const { entries: executions } = await meeting.listExecutions({ runId });
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: executions[0].metadata.context.runtime.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(run.createdAt));
  assert.deepEqual(result.files, [
    {
      path: join(workDir, `${date}-Archive review.md`),
      change: "created",
      description: "Complete meeting minutes",
    },
  ]);
  assert.match(
    await readFile(result.files[0].path, "utf8"),
    /Ada will confirm the rollout on Friday/,
  );
  assert.equal(
    await readFile(join(workDir, "previous.md"), "utf8"),
    "A previous file",
  );
  const steps = ["prepare", "analyze", "draft", "review", "save"];
  assert.deepEqual(
    executions.map(({ kind }) => kind),
    ["code", "agent", "agent", "agent", "code"],
  );
  assert.ok(
    executions.every(
      ({ runId: id, parentId, completion }) =>
        id === runId &&
        parentId === undefined &&
        completion.result.status === "succeeded",
    ),
  );
  assert.deepEqual(Object.keys(run.workflow.steps), steps);
  assert.equal(run.workflow.next, null);
  assert.deepEqual(run.workflow.steps.save, result.value);

  const events = await Array.fromAsync(meeting.observeRun(runId));
  const trace = events.flatMap(({ type, data }) => {
    if (type === "step") return [[data.name, data.action]];
    if (type === "execution") return [[data.executionId, data.action]];
    if (type === "storage") return [["storage", data]];
    return [];
  });
  assert.deepEqual(
    trace,
    steps.flatMap((step, index) => {
      const { executionId } = executions[index];
      return [
        [step, "started"],
        [executionId, "created"],
        ...(step === "save" ? [["storage", result.files[0]]] : []),
        [executionId, "completed"],
        [step, "committed"],
      ];
    }),
  );
  assert.equal(events.at(-1).type, "finished");
  assert.deepEqual(events.at(-1).data, result);
  const agents = executions.filter(({ kind }) => kind === "agent");
  assert.equal(agents[0].completion.agent.usage.totalTokens, 15);
  assert.equal(agents[0].metadata.runtime.nodeVersion, process.versions.node);
  assert.equal(responses.length, 0);
} finally {
  await meeting.close();
}

const projectLoom = "@intloom-fixture/project-loom";
const fallbackRoot = join(root, "global-use");
await mkdir(fallbackRoot);
const projectKernel = await openKernel({
  dataDir: join(root, "project-data"),
  globalModulesDir: join(root, "node_modules"),
});
try {
  assert.equal(
    (await projectKernel.listLooms()).find(
      (loom) => loom.packageName === projectLoom,
    )?.usage,
    "project",
  );
  for (const [projectDir, source] of [
    [root, "npm-project"],
    [fallbackRoot, "npm-global"],
  ]) {
    await writeFile(
      join(projectDir, "intloom.json"),
      JSON.stringify({
        schemaVersion: "0.6",
        looms: { [projectLoom]: "1.2.3" },
      }),
    );
    const { loom } = await projectKernel.loadLoom({
      name: projectLoom,
      projectDir,
    });
    assert.equal(loom.source, source);
    assert.equal(loom.projectDir, projectDir);
    const { runId } = await projectKernel.startRun({
      loom,
      input: { prompt: source },
    });
    const result = runResultSchema.parse(await projectKernel.waitRun(runId));
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    assert.equal(result.value, projectDir);
    assert.equal(
      await readFile(join(projectDir, "project-result.txt"), "utf8"),
      source,
    );
    assert.deepEqual(result.files, []);
    assert.equal(
      (await projectKernel.listExecutions({ runId })).entries.length,
      1,
    );
  }
} finally {
  await projectKernel.close();
}
console.log(
  `Archived ${version} Hello Code and Trip Planner Simple records, Meeting Step and Storage records, and project Loom bindings passed. Models were scripted.`,
);
