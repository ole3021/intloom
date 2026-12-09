// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: The standalone consumer supplies an offline provider key in this process only.
import assert from "node:assert/strict";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  mergeRunStateUpdate,
  startServer,
  runResultSchema,
} from "@intloom/kernel";
import { assertEntryRecords } from "./entry-records.mjs";
import projectEntry from "@intloom-fixture/project-loom";
import projectManifest from "@intloom-fixture/project-loom/loom.json" with {
  type: "json",
};

const root = await realpath(process.cwd());
assert.equal(projectEntry.kind, projectManifest.entry.kind);
await assert.rejects(import("@intloom-fixture/project-loom/src/adapt.js"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});
const directory = (name) =>
  dirname(
    fileURLToPath(import.meta.resolve(`@intloom-example/${name}/loom.json`)),
  );
const kernelModule = import.meta.resolve("@intloom/kernel");
const { version } = JSON.parse(
  await readFile(new URL("../package.json", kernelModule), "utf8"),
);
const hello = await startServer({ dataDir: join(root, "hello-data") });
try {
  const { loom, input } = await hello.loadLoom({
    directory: directory("hello-loom"),
  });
  assert.equal(loom.version, version);
  assert.equal(input.schema.properties.nickname.type, "string");
  assert.equal(input.schema.properties.nickname.maxLength, 50);
  const invalid = await hello.startRun({ loom, input: { nickname: " " } });
  const rejected = await hello.waitRun(invalid.runId);
  assert.equal(rejected.execution.error.type, "validation");
  assert.equal((await hello.getRun(invalid.runId)).entryExeId, undefined);
  assert.deepEqual(
    (await hello.listExes({ runId: invalid.runId })).entries,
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
  const history = await hello.listHistory(runId);
  const summaries = await hello.listRuns({ status: "ended", limit: 1 });
  const second = await hello.listRuns({
    status: "ended",
    cursor: summaries.nextCursor,
    limit: 1,
  });
  const [summary] = second.entries;
  assert.equal(summary.runId, runId);
  assert.equal(summary.conclusion, "succeeded");
  assert.deepEqual(summary.status, { kind: "ended", reason: "completed" });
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
      "status",
    ].sort(),
  );
  assert.ok(!JSON.stringify(second).includes("Ada"));
  assert.ok(!JSON.stringify(history).includes("Ada"));
  const finished = history.find((entry) => entry.type === "finished");
  assert.deepEqual(
    (await hello.getHistoryEntry(finished.historyId)).data,
    result,
  );
  if (snapshot.state.status.kind === "open") {
    for await (const { updateState: update } of hello.subscribeRunState(runId, {
      cursor: snapshot.cursor,
    })) {
      if (!update) continue;
      snapshot = mergeRunStateUpdate(snapshot, update);
      if (snapshot.state.status.kind === "ended") break;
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
  assert.deepEqual(
    history.filter((item) => item.type === "exe").map((item) => item.action),
    ["created", "completed"],
  );
  assert.ok(result.value.includes("Ada"));
  assert.ok(result.value.includes(`Hello Loom: ${version}`));
} finally {
  await hello.stop();
}

// Exercise the installed adapter and worker with an offline provider at the host boundary.
const { createAgentAdapter } = await import(
  new URL("./executions/agent/model.js", kernelModule)
);
const { openRuntime } = await import(new URL("./runtime.js", kernelModule));
const tripName = "@intloom-example/trip-planner-simple";
const tripPrompt = "Two ideas for Suzhou.";
const tripText = "Morning: a garden. Afternoon: a gallery.";
let tripCalls = 0;
const planner = await startServer({
  dataDir: join(root, "planner-data"),
  globalModulesDir: join(root, "node_modules"),
  modelOverrides: { default: { id: "openai/gpt-4o" } },
});
const fetchFromHost = globalThis.fetch;
const previousKey = process.env.OPENAI_API_KEY;
process.env.OPENAI_API_KEY = "offline-fixture";
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  const body = await request.json();
  assert.equal(body.model, "gpt-4o");
  assert.ok(JSON.stringify(body.input).includes(tripPrompt));
  tripCalls++;
  return Response.json({
    id: `resp_${tripCalls}`,
    model: body.model,
    status: "completed",
    output: [
      {
        type: "message",
        role: "assistant",
        id: `msg_${tripCalls}`,
        content: [{ type: "output_text", text: tripText, annotations: [] }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 5 },
  });
};
try {
  const [, , localBuild] = process.argv;
  assert.ok(localBuild);
  assert.equal(
    (await planner.listLooms()).find(
      ({ packageName }) => packageName === tripName,
    )?.status,
    "available",
  );
  const local = await planner.loadLoom({ directory: localBuild });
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
    (await planner.listExes({ runId: invalid.runId })).entries,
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
    assert.equal(
      (await planner.listHistory(runId)).filter(
        (item) => item.exeId === execution.exeId && item.type === "exe",
      ).length,
      2,
    );
  }
  assert.equal(tripCalls, 2);
} finally {
  globalThis.fetch = fetchFromHost;
  if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousKey;
  await planner.stop();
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
  {
    dataDir: join(root, "meeting-data"),
    env: { TZ: "UTC" },
    modelOverrides: { default: { id: "offline/archived-meeting-fixture" } },
  },
  createAgentAdapter(provider, "offline/archived-meeting-fixture"),
);
try {
  const { loom, permissions } = await meeting.loadLoom({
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
  const { outcome } = await meeting.getRunOutcome(runId);
  assert.equal(outcome.value.summary, "- Confirm the rollout on Friday.");
  assert.equal(
    join(outcome.workDir, outcome.value.items[0].path),
    result.files[0].path,
  );
  const run = await meeting.getRun(runId);
  assert.equal(run.entryKind, "workflow");
  assert.equal(run.entryExeId, undefined);
  assert.equal(run.phase, "finished");
  assert.deepEqual(run.result, result);
  assert.equal(run.questions.length, 0);
  const { entries: executions } = await meeting.listExes({ runId });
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

  const events = await Promise.all(
    (await meeting.listHistory(runId)).map((item) =>
      meeting.getHistoryEntry(item.historyId),
    ),
  );
  const trace = events.flatMap(({ type, data }) => {
    if (type === "step") return [[data.name, data.action]];
    if (type === "exe") return [[data.exeId, data.action]];
    if (type === "storage") return [["storage", data]];
    return [];
  });
  assert.deepEqual(
    trace,
    steps.flatMap((step, index) => {
      const { exeId } = executions[index];
      return [
        [step, "started"],
        [exeId, "created"],
        ...(step === "save" ? [["storage", result.files[0]]] : []),
        [exeId, "completed"],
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
  await meeting.stop();
}

const projectLoom = "@intloom-fixture/project-loom";
const fallbackRoot = join(root, "global-use");
await mkdir(fallbackRoot);
const projectKernel = await startServer({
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
    assert.equal((await projectKernel.listExes({ runId })).entries.length, 1);
  }
} finally {
  await projectKernel.stop();
}
console.log(
  `Archived ${version} Hello Code and Trip Planner Simple records, Meeting Step and Storage records, and project Loom bindings passed. Models were scripted.`,
);
