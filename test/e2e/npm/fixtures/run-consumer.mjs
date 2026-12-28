// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: The standalone consumer supplies an offline provider key in this process only.
import assert from "node:assert/strict";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeRunStateUpdate, runResultSchema } from "@intloom/kernel";
import { startServer } from "@intloom/kernel/diagnostics";
import { modelOverrides, modelResponse } from "./offline-model.mjs";
import { meetingReplies, source as meetingSource } from "./example-data.mjs";
import { assertEntryRecords } from "./entry-records.mjs";
import projectEntry from "@intloom-fixture/project-loom";
import * as notes from "@intloom-fixture/notes";
import notesManifest from "@intloom-fixture/notes/loom.json" with {
  type: "json",
};
import projectManifest from "@intloom-fixture/project-loom/loom.json" with {
  type: "json",
};

const root = await realpath(process.cwd());
assert.equal(notesManifest.artifact.formatVersion, 5);
assert.deepEqual(Object.keys(notes), ["approve", "query", "read", "save"]);
assert.equal(notes.save.inputSchema.parse({ note: " test " }).note, "test");
assert.equal(notes.query.kind, "agent");
assert.equal(projectEntry.kind, projectManifest.entries.main.entry.kind);
await assert.rejects(import("@intloom-fixture/project-loom/src/adapt.js"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});
const directory = (name) =>
  dirname(fileURLToPath(import.meta.resolve(`@intloom/${name}/loom.json`)));
const loomVersion = async (name) =>
  JSON.parse(await readFile(join(directory(name), "package.json"), "utf8"))
    .version;
const kernelModule = import.meta.resolve("@intloom/kernel");
const { version } = JSON.parse(
  await readFile(new URL("../package.json", kernelModule), "utf8"),
);
const hello = await startServer({
  dataDir: join(root, "hello-data"),
  env: {
    NODE_OPTIONS: `--import=${new URL("./offline-fetch.mjs", import.meta.url).href}`,
  },
});
try {
  const { loom, input } = await hello.resolveLoom({
    directory: directory("hello-loom"),
  });
  assert.equal(loom.version, await loomVersion("hello-loom"));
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
  assert.equal(summary.displayName, "Hello Loom");
  assert.deepEqual(summary.status, { kind: "ended", reason: "completed" });
  assert.deepEqual(
    Object.keys(summary).sort(),
    [
      "runId",
      "loom",
      "displayName",
      "entryId",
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
  assert.match(result.value, /Offline City/);
  assert.ok(result.value.includes("Ada"));
  assert.ok(result.value.includes(`Hello Loom: ${loom.version}`));
  assert.doesNotMatch(result.value, /Intloom[:：]|\bIntloom\s+v?\d+\./i);
} finally {
  await hello.stop();
}

// Exercise the installed adapter and worker with an offline provider at the host boundary.
process.env.OPENAI_API_KEY = "offline-cli-fixture";
const tripName = "@intloom-example/trip-planner-simple";
const tripPrompt = "Two ideas for Suzhou.";
const tripText = "Morning: a garden. Afternoon: a gallery.";
let tripCalls = 0;
const planner = await startServer({
  dataDir: join(root, "planner-data"),
  globalModulesDir: join(root, "node_modules"),
  modelOverrides,
});
globalThis.fetch = (input, init) =>
  modelResponse(new Request(input, init), (body) => {
    assert.ok(JSON.stringify(body.input).includes(tripPrompt));
    tripCalls++;
    return { value: tripText };
  });
try {
  const [, , localBuild] = process.argv;
  assert.ok(localBuild);
  assert.equal(
    (await planner.listLooms()).find(
      ({ packageName }) => packageName === tripName,
    )?.status,
    "available",
  );
  const local = await planner.resolveLoom({ directory: localBuild });
  const installed = await planner.resolveLoom({ name: tripName });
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
  }
  assert.equal(tripCalls, 2);
} finally {
  await planner.stop();
}

const [analysis, draft, approval] = meetingReplies;
const responses = [
  analysis,
  { ...draft, bullets: ["Confirm the rollout."] },
  {
    passed: false,
    issues: [
      {
        problem: "Missing date",
        basis: "The team agreed on Friday.",
        revision: "Include Friday.",
      },
    ],
  },
  draft,
  approval,
];
globalThis.fetch = (input, init) =>
  modelResponse(new Request(input, init), (body) => {
    assert.match(JSON.stringify(body.input), /matching this JSON Schema/);
    assert.equal(body.text?.format?.type ?? "text", "text");
    const value = responses.shift();
    assert.ok(value, "Unexpected Agent call");
    return { value };
  });
const meeting = await startServer({
  dataDir: join(root, "meeting-data"),
  env: { TZ: "UTC" },
  modelOverrides: { ...modelOverrides, reasoning: modelOverrides.default },
});
try {
  const { loom, permissions } = await meeting.resolveLoom({
    directory: directory("meeting-notes"),
  });
  assert.equal(loom.version, await loomVersion("meeting-notes"));
  assert.deepEqual(permissions, ["input.read", "storage.create"]);
  const path = join(root, "original.txt");
  const workDir = join(root, "minutes");
  await writeFile(path, meetingSource);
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
  assert.equal(run.entryExecutionId, undefined);
  assert.equal(run.phase, "finished");
  assert.deepEqual(run.result, result);
  assert.equal(run.questions.length, 0);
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
  const steps = [
    "prepare",
    "analyze",
    "draft",
    "review",
    "revise",
    "recheck",
    "save",
  ];
  assert.deepEqual(run.workflow.steps.revise, draft);
  assert.deepEqual(
    executions.map(({ kind }) => kind),
    ["code", "agent", "agent", "agent", "agent", "agent", "code"],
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
  await meeting.stop();
}

const projectLoom = "@intloom-fixture/project-loom";
const fallbackRoot = join(root, "global-use");
await mkdir(fallbackRoot);
const museum = "https://museum.example.org/hours";
const projectKernel = await startServer({
  web: {
    provider: {
      async search({ query }) {
        assert.equal(query, "museum");
        return {
          status: "ok",
          results: [
            { url: museum, title: "Visitor hours", snippet: "See schedule" },
          ],
        };
      },
      async read({ url }) {
        assert.equal(url, museum);
        return { status: "ok", url, text: "Open on Saturdays" };
      },
    },
  },
  modelOverrides: { reasoning: modelOverrides.default },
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
  const name = notesManifest.package.name;
  await projectKernel.project({ action: "init", projectDir: root });
  const { loom: notesLoom } = await projectKernel.project({
    action: "add",
    projectDir: root,
    name,
    range: "0.1.0",
  });
  assert.equal(notesLoom.source, "npm-project");
  const note = await projectKernel.startRun({
    loom: notesLoom,
    entryId: "save",
    input: { note: "test" },
  });
  const saved = await projectKernel.waitRun(note.runId);
  assert.deepEqual(saved.value, ["save", "test"], JSON.stringify(saved));
  assert.equal(saved.outputs.status, "ready");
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
    const { loom } = await projectKernel.resolveLoom({
      name: projectLoom,
      projectDir,
    });
    assert.equal(loom.source, source);
    assert.equal(loom.projectDir, projectDir);
    const research = await projectKernel.startRun({
      loom,
      input: { prompt: "research" },
    });
    const answer = await projectKernel.waitRun(research.runId);
    assert.equal(answer.value, "Open on Saturdays", JSON.stringify(answer));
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
  await projectKernel.stop();
}
console.log(
  `Kernel ${version}: Hello ${await loomVersion("hello-loom")}, Trip Planner Simple, Meeting Notes ${await loomVersion("meeting-notes")} and project-only Loom bindings passed. Models were scripted.`,
);
