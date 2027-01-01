import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { testRender } from "@opentui/react/test-utils";
import { outcome } from "@intloom/loom-sdk";
import { common } from "../../dist/i18n/common.js";
import { Workspace } from "../../dist/interactive/workspace.js";
import { t } from "../../dist/interactive/ui/messages.js";
import { SubmissionUnknownError } from "../../dist/operations/workspace.js";

const loom = {
  name: "@example/notes",
  version: "1.0.0",
  directory: "/tmp/notes",
  source: "local-build",
};
const loaded = {
  loom,
  name: "Notes",
  entryKind: "code",
  description: "Take notes",
  requiredPurposes: [],
  missingPurposes: [],
  permissions: [],
  workDir: { source: "run" },
  input: {
    kind: "custom",
    schema: { type: "object", properties: { topic: { type: "string" } } },
  },
};
const runId = "10000000-0000-4000-8000-000000000001";
const at = "2026-04-11T01:01:01Z";
const questionId = "30000000-0000-4000-8000-000000000003";
const waiting = {
  questionId,
  status: "pending",
  issues: [],
  question: {
    mode: "single",
    question: "Where?",
    options: [
      { label: "Train", value: "rail" },
      { label: "Walk", value: "walk" },
    ],
    allowDefer: true,
  },
};
const state = {
  runId,
  loom,
  displayName: "Notes",
  entryKind: "code",
  phase: "running",
  createdAt: at,
  updatedAt: at,
  status: { kind: "open" },
  questions: [],
  executions: [],
  files: [],
  usage: {},
  agentExecutionCount: 0,
};
const history = [
  { runId, at, type: "created", historyId: 1, entryKind: "code" },
  {
    runId,
    at,
    type: "execution",
    historyId: 2,
    action: "created",
    executionId: "E-1",
  },
];
const info = {
  instanceId: "live-instance",
  kernelVersion: "1",
  protocolVersion: "0.18",
  dataDir: "/tmp/data",
};
const base = {
  service: async () => ({ info, active: [] }),
  listProviders: async () => [],
  listRuns: async () => ({ entries: [], issues: [] }),
  listLooms: async () => [
    {
      packageName: loom.name,
      status: "available",
      name: "Notes",
      description: "Take notes",
      version: "1.0.0",
    },
  ],
  resolveLoom: async () => loaded,
  async *watch() {
    yield { state, history };
  },
};
async function render(
  context,
  api = {},
  options = {},
  width = 80,
  height = 24,
) {
  let screen;
  await act(async () => {
    screen = await testRender(
      createElement(Workspace, { api: { ...base, ...api }, ...options }),
      { width, height, kittyKeyboard: true },
    );
  });
  context.after(async () => {
    await act(async () => screen.dispose());
  });
  const frame = () => screen.captureCharFrame();
  async function press(...keys) {
    for (const key of keys) {
      await act(async () => {
        if (typeof key === "object") {
          if (key.paste) await screen.mockInput.pasteBracketedText(key.paste);
          else screen.resize(key.width, key.height);
        } else screen.mockInput.pressKey(key);
        await screen.flush();
      });
      await screen.flush();
    }
    return frame();
  }
  await screen.flush();
  return {
    press,
    frame,
    async waitFor(condition) {
      await act(async () => context.waitFor(condition));
      await screen.flush();
    },
    renderer: screen.renderer,
    async resolve(promise, data) {
      await act(async () => {
        promise.resolve(data);
        await screen.flush();
      });
      await screen.flush();
    },
  };
}
test("workspace opens with no Runs and sends optional fields only after explicit Start", async (context) => {
  const launches = [];
  const { press, frame } = await render(context, {
    startRun: async (...args) => {
      launches.push(args);
      return { runId };
    },
  });
  assert.ok(frame().includes(t.empty), frame());
  assert.match(await press("n"), /Take notes/);
  assert.match(await press(..."qm ./[]"), /qm \.\/\[\]/);
  assert.match(await press("ESCAPE"), /› Notes/);
  assert.match(await press("TAB"), /@example\/notes/);
  assert.match(await press("RETURN"), /topic/);
  assert.ok(frame().includes(t.attachFiles), frame());
  assert.ok(frame().includes(t.attachDirs), frame());
  assert.equal(launches.length, 0);
  await press("RETURN", ..."x y.", "TAB", "RETURN");
  assert.equal(launches.length, 1, frame());
  assert.equal(launches[0][1].input.topic, "x y.");
  assert.ok(frame().includes(runId), frame());
});

async function setupForm(context, schema, extra = {}) {
  const submissions = [];
  const screen = await render(
    context,
    {
      startRun: async (_, request) => {
        submissions.push(structuredClone(request));
        return { runId };
      },
    },
    { initialLoom: { ...loaded, input: { kind: "custom", schema }, ...extra } },
    60,
    16,
  );
  await screen.press("RETURN");
  return { ...screen, submissions };
}

test("new forms open on required input, isolate keys and keep Start separate from editing", async (context) => {
  const { press, frame, submissions } = await setupForm(context, {
    type: "object",
    properties: { nickname: { type: "string" } },
    required: ["nickname"],
  });
  assert.match(frame(), /› nickname/);
  assert.ok(!frame().includes(t.attachFiles), frame());
  const text = "m x f p ./[]";
  await press(...text, "RETURN");
  assert.ok(frame().includes(t.runOptions), frame());
  assert.deepEqual(submissions, []);
  await press("TAB");
  assert.doesNotMatch(frame(), /[└┘╰╯]/);
  assert.ok(frame().includes(text), frame());
  assert.ok(frame().includes(`› ▶ ${t.launch}`), frame());
  assert.deepEqual(submissions, []);
  await press("ESCAPE", "TAB", "RETURN");
  assert.deepEqual(submissions, [{ input: { nickname: text }, envNames: [] }]);
});

test("required fields skip optional rows, retain invalid input and advance to the choice menu", async (context) => {
  const { press, frame, submissions } = await setupForm(context, {
    type: "object",
    properties: {
      optional: { type: "string" },
      topic: { type: "string" },
      count: { type: "integer" },
      kind: { type: "string", enum: ["short", "full"] },
    },
    required: ["topic", "count", "kind"],
  });
  assert.match(frame(), /› topic/);
  await press({ paste: "中文" }, "RETURN", "x", "TAB");
  assert.match(frame(), /› count/);
  assert.ok(frame().includes(`count · ${t.fieldHints.integer}`), frame());
  assert.match(frame(), /\bx\b/);
  await press("ESCAPE", "ARROW_UP", "RETURN");
  assert.ok(!frame().includes(`count · ${t.fieldHints.integer}`), frame());
  await press("ESCAPE", "ARROW_DOWN", "RETURN", "BACKSPACE", "0", "RETURN");
  assert.match(frame(), /› kind/);
  await press("ARROW_DOWN", "RETURN", "TAB");
  assert.match(frame(), /中文/);
  assert.match(frame(), /full/);
  assert.doesNotMatch(frame(), /optional/);
  assert.deepEqual(submissions, []);
  await press("RETURN");
  assert.deepEqual(submissions, [
    { input: { topic: "中文", count: 0, kind: "full" }, envNames: [] },
  ]);
});

test("choice menus reopen on the saved value and keep partially labelled options", async (context) => {
  const schema = {
    type: "object",
    properties: { city: { type: "string", enum: ["SZ", "HZ", ""] } },
    required: ["city"],
  };
  const { press, frame, submissions } = await setupForm(context, schema, {
    input: {
      kind: "custom",
      schema,
      display: {
        fields: { city: { enumLabels: { SZ: "Suzhou", "": "None" } } },
      },
    },
  });
  assert.doesNotMatch(frame(), /\[✓\]/);
  await press("ARROW_DOWN", "RETURN", "RETURN", "RETURN", "TAB");
  assert.match(frame(), /HZ/);
  await press("ESCAPE", "RETURN", "ARROW_DOWN", "RETURN", "TAB");
  assert.match(frame(), /None/);
  await press("RETURN");
  assert.deepEqual(submissions, [{ input: { city: "" }, envNames: [] }]);
});

test("a required path offers the picker after text and review shows the resolved source", async (context) => {
  const schema = {
    type: "object",
    properties: { title: { type: "string" }, source: { type: "string" } },
    required: ["title", "source"],
  };
  const { press, frame, submissions } = await setupForm(context, schema, {
    input: {
      kind: "custom",
      schema,
      display: { fields: { source: { control: "file" } } },
    },
  });
  await press("x", "RETURN");
  assert.ok(frame().includes(t.browse), frame());
  await press(
    "RETURN",
    { paste: "notes.md" },
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    { paste: "/tmp" },
    "TAB",
  );
  assert.ok(
    frame().replace(/\s/g, "").includes(resolve("notes.md").replace(/\s/g, "")),
    frame(),
  );
  await press("RETURN");
  assert.deepEqual(submissions, [
    {
      input: { title: "x", source: resolve("notes.md") },
      workDir: resolve("/tmp"),
      envNames: [],
    },
  ]);
});

test("mode drafts keep multiline text and restore the last field after JSON correction", async (context) => {
  const { press, frame, submissions } = await setupForm(context, {
    oneOf: [
      {
        type: "object",
        properties: { prompt: { type: "string" } },
        required: ["prompt"],
      },
      {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
      },
    ],
  });
  await press(
    "RETURN",
    "x",
    "RETURN",
    "m",
    "ESCAPE",
    "ARROW_RIGHT",
    "RETURN",
    "n",
    "ESCAPE",
    "ARROW_RIGHT",
    "RETURN",
    "{",
    "TAB",
  );
  assert.ok(frame().includes(t.jsonHint), frame());
  await press("}", "TAB");
  assert.ok(frame().includes(`› ▶ ${t.launch}`), frame());
  await press("ESCAPE", "ARROW_RIGHT", "ESCAPE", " ", ..."draft", "RETURN");
  assert.match(frame(), /x m/);
  assert.deepEqual(submissions, []);
  await press("TAB", "RETURN");
  assert.deepEqual(submissions, [{ input: { prompt: "x\nm" }, envNames: [] }]);
});

test("compact Run options keep working directory and attachments visible in review", async (context) => {
  const { press, frame, submissions } = await setupForm(
    context,
    loaded.input.schema,
    { workDir: { source: "required" } },
  );
  await press("TAB");
  assert.ok(frame().includes(t.required), frame());
  await press(
    { paste: "/tmp" },
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    { paste: "/tmp/a.txt" },
    "ESCAPE",
    "ESCAPE",
    " ",
    ..."draft",
    "RETURN",
  );
  assert.ok(frame().includes(`› ${t.attachFiles}`), frame());
  await press("TAB");
  assert.match(frame(), /\/tmp\/a.txt/);
  assert.ok(frame().includes(t.workDir), frame());
  assert.deepEqual(submissions, []);
  await press("RETURN");
  assert.deepEqual(submissions, [
    {
      input: {},
      envNames: [],
      workDir: "/tmp",
      inputResources: { files: ["/tmp/a.txt"] },
    },
  ]);
});

test("Explorer offers an upgrade in the same data directory for an incompatible installation", async (context) => {
  const name = "@intloom/hello-loom";
  const { press, frame } = await render(context, {
    dataDir: "/tmp/old data",
    listLooms: async () => [
      {
        status: "unavailable",
        packageName: name,
        error: {
          type: "load",
          message: "Missing loom field",
          details: { reason: "incompatible-loom", name, version: "0.0.0" },
        },
      },
    ],
  });
  assert.ok((await press("n")).includes(t.unavailable), frame());
  await press("ESCAPE", "TAB");
  assert.ok(
    frame().includes(`intloom loom upgrade ${name} --data-dir '/tmp/old data'`),
    frame(),
  );
});
test("version management confirms installs, imports, default changes and removal, and opens an exact version", async (context) => {
  const writes = [];
  const identity = { name: loom.name, version: loom.version };
  const selection = {
    ...identity,
    default: true,
    directory: loom.directory,
    store: { status: "ready", applied: [], declared: [] },
  };
  const { press, frame } = await render(context, {
    listInstallations: async () => [selection],
    installLoom: async (input) => {
      writes.push(["install", input]);
      return selection;
    },
    setDefaultVersion: async (input) => writes.push(["use", input]),
    removeLoom: async (input) => writes.push(["remove", input]),
    upgradeLoom: async (name) => {
      writes.push(["upgrade", name]);
      return { ...identity, status: "current" };
    },
    resolveLoom: async (input) => {
      assert.deepEqual(input, identity);
      return { ...loaded, loom: { ...loom, source: "managed" } };
    },
  });
  const exact = `${loom.name}@${loom.version}`;
  assert.ok((await press("n", "ESCAPE", "v")).includes(exact), frame());
  await press("i", { paste: "not@latest" }, "RETURN");
  assert.ok(frame().includes(t.packages.target.slice(0, 10)), frame());
  await press(
    "ESCAPE",
    "i",
    { paste: exact },
    "RETURN",
    "RETURN",
    "x",
    "n",
    "d",
    "ESCAPE",
  );
  assert.deepEqual(writes, []);
  await press(
    "i",
    { paste: exact },
    "RETURN",
    "y",
    "g",
    { paste: loom.name },
    "RETURN",
    "y",
    "u",
    "y",
    "d",
    "y",
    "x",
    "y",
  );
  assert.deepEqual(
    writes,
    [
      ["install", identity],
      ["install", { name: loom.name, fromGlobal: true }],
      ["upgrade", loom.name],
      ["use", identity],
      ["remove", identity],
    ],
    frame(),
  );
  assert.match(await press("RETURN"), /topic/);
});
test("Explorer reviews pending shared Store migration before setup and refreshes the selected build", async (context) => {
  const writes = [];
  const selection = {
    ...loaded,
    store: { status: "migration-required", applied: [], declared: ["1.0.0"] },
  };
  const { press, frame } = await render(
    context,
    {
      resolveLoom: async () => selection,
      migrateLoom: async (input) => {
        writes.push(input);
        selection.store = {
          ...selection.store,
          status: "ready",
          applied: ["1.0.0"],
        };
        return selection.store;
      },
    },
    { initialLoom: selection },
  );
  assert.ok((await press("RETURN")).includes(t.packages.migrate), frame());
  await press("RETURN");
  assert.deepEqual(writes, []);
  await press("RETURN", "y");
  assert.deepEqual(writes, [loom]);
  assert.match(await press("RETURN"), /topic/);
});
test("unsupported Run records have local diagnostics and leave other Runs accessible", async (context) => {
  const { press, frame } = await render(context, {
    listRuns: async () => ({ entries: [state], issues: [questionId] }),
  });
  assert.ok(frame().includes(t.issuesKey), frame());
  assert.ok((await press("i")).includes(questionId), frame());
  assert.ok((await press("ESCAPE", "RETURN")).includes(runId), frame());
});
test("draft survives Escape and Space palette without sending to Kernel", async (context) => {
  const { press, frame } = await render(context, {}, { initialLoom: loaded });
  assert.match(frame(), /Take notes/);
  await press(
    "RETURN",
    "RETURN",
    ..."draft 1",
    "ESCAPE",
    "ESCAPE",
    " ",
    ..."draft",
  );
  assert.ok(frame().includes(t.draft), frame());
  assert.match(await press("RETURN"), /draft 1/);
  await press("x", "RETURN");
  assert.match(frame(), /draft 1/);
  await press("x", "y", " ", ..."draft");
  assert.ok(!frame().includes(`${t.draft}  Notes`), frame());
});
const namedLoom = {
  ...loaded,
  input: undefined,
  entryKind: undefined,
  entries: ["save", "lookup"].map((entryId) => ({
    entryId,
    entryKind: "code",
    input: loaded.input,
    requiredPurposes: [],
    output: {},
    ...(entryId === "save" && {
      name: "Save note",
      description: "Keep a draft",
    }),
  })),
};
test("the workspace highlights the default operation and waits for a choice", async (context) => {
  const initialLoom = { ...namedLoom, defaultEntry: "lookup" };
  const choices = [];
  const { frame, press } = await render(
    context,
    {
      async resolveLoom({ entryId }) {
        choices.push(entryId);
        return { ...initialLoom, ...loaded, entryId };
      },
    },
    { initialLoom },
  );
  const label = `lookup  [${common.defaultOperation}]`;
  assert.ok(frame().includes(label), frame());
  assert.ok((await press("RETURN")).includes(`› ${label}`), frame());
  assert.deepEqual(choices, []);
  assert.match(await press("RETURN"), /topic/);
  assert.deepEqual(choices, ["lookup"]);
  assert.match(
    await press("ESCAPE", "ARROW_UP", "RETURN"),
    /Save note \(save\)/,
  );
  assert.deepEqual(choices, ["lookup", "save"]);
});
test("named entries have independent drafts and a selection is sent with the right input", async (context) => {
  const { entries } = namedLoom;
  const calls = [];
  const { frame, press } = await render(
    context,
    {
      async resolveLoom({ entryId }) {
        assert.ok(entries.some((item) => item.entryId === entryId));
        return { ...loaded, entryId, entries };
      },
      async startRun(selected, request) {
        calls.push([selected.entryId, request.input.topic]);
        return { runId };
      },
    },
    { initialLoom: namedLoom },
  );
  assert.match(frame(), /Save note \(save\)/);
  assert.ok((await press("RETURN")).includes(t.entries), frame());
  assert.match(await press("RETURN"), /Save note \(save\)/);
  await press("RETURN", ..."draft one", "ESCAPE", "ESCAPE");
  assert.ok(frame().includes(t.entries), frame());
  assert.match(await press("ARROW_DOWN", "RETURN"), /lookup/);
  assert.doesNotMatch(frame(), /draft one/);
  await press(
    "RETURN",
    ..."draft two",
    "ESCAPE",
    "ESCAPE",
    "ARROW_UP",
    "RETURN",
  );
  assert.match(frame(), /draft one/);
  assert.doesNotMatch(frame(), /draft two/);
  assert.deepEqual(calls, []);
  await press("TAB", "RETURN");
  assert.deepEqual(calls, [["save", "draft one"]]);
});
test("a new Run from history loads the recorded entry and never submits without review", async (context) => {
  const selected = [];
  const original = { ...state, entryId: "lookup", entryName: "Lookup" };
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: {
            ...ended,
            ...original,
            status: ended.status,
            phase: ended.phase,
          },
          history,
          outcome: result,
        };
      },
      async historyDetail() {
        return {
          status: "found",
          entry: {
            type: "created",
            data: { ...original, input: { topic: "river" } },
          },
        };
      },
      async resolveLoom(request) {
        selected.push(request);
        return { ...loaded, entryId: request.entryId };
      },
    },
    { initialRunId: runId },
  );
  assert.match(frame(), /Lookup/);
  assert.match(await press("n"), /river/);
  assert.deepEqual(selected, [
    { directory: loom.directory, entryId: "lookup" },
  ]);
});
test("only explicit no-input launches directly and an unknown receipt never retries", async (context) => {
  let count = 0;
  const initialLoom = {
    ...loaded,
    input: { kind: "custom", schema: { type: "object", properties: {} } },
  };
  const { press, frame } = await render(
    context,
    {
      startRun: async () => {
        count++;
        throw new SubmissionUnknownError(
          "1082aebc-63b1-4424-893e-47a432dee0fe",
        );
      },
    },
    { initialLoom },
  );
  assert.equal(count, 0);
  await press("RETURN");
  assert.equal(count, 1, frame());
  assert.ok(frame().includes(t.unknown.slice(0, 10)), frame());
  assert.match(frame(), /intloom receipt 1082aebc-63b1-4424-893e-47a432dee0fe/);
  await press("ESCAPE", " ");
  assert.equal(count, 1);
});
test("history expands by Run and history or execution ID, cancellation needs y", async (context) => {
  const details = [];
  const cancellations = [];
  const { press, frame } = await render(
    context,
    {
      historyDetail: async (input) => {
        details.push(input);
        return { status: "found", entry: { data: "recorded value" } };
      },
      cancel: async (id) => {
        cancellations.push(id);
        return { status: "requested" };
      },
    },
    { initialRunId: runId },
    124,
    32,
  );
  assert.match(frame(), /E-1/);
  assert.match(await press("RETURN"), /recorded value/);
  await press("ESCAPE", "e");
  assert.deepEqual(details, [
    { runId, historyId: 2 },
    { runId, executionId: "E-1" },
  ]);
  await press("ESCAPE", "x", "RETURN");
  assert.deepEqual(cancellations, []);
  await press("x", "y");
  assert.deepEqual(cancellations, [runId]);
  assert.ok(frame().includes(t.requested), frame());
});
test("Agent receipts distinguish requested and reported effort, zero and missing usage", async (context) => {
  const receipts = [
    {
      model: "legacy",
      modelRef: {
        model: "legacy",
        type: "openai_compatible",
        instance: "user",
        options: { reasoningEffort: "medium" },
      },
    },
    {
      model: "writer",
      effort: {
        step: "draft",
        modelPurpose: "default",
        effective: { source: "service_default" },
        reported: "medium",
      },
      usage: { reasoningTokens: 58 },
    },
    {
      model: "reviewer",
      effort: {
        step: "check",
        modelPurpose: "reasoning",
        effective: { source: "run", value: "high" },
        requested: "high",
        reported: "low",
      },
      usage: { reasoningTokens: 0 },
    },
  ];
  const rows = receipts.map((facts, index) => ({
    ...facts,
    type: "agent-receipt",
    runId,
    at,
    historyId: index + 1,
    executionId: `E-${index + 1}`,
  }));
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: {
            ...state,
            agentExecutionCount: 3,
            usage: { reasoningTokens: { known: 58, reportedBy: 2 } },
          },
          history: rows,
        };
      },
      historyDetail: async ({ historyId, executionId }) => {
        if (executionId)
          return {
            status: "found",
            execution: { completion: { agent: receipts[1] } },
          };
        return {
          status: "found",
          entry: {
            type: "agent-receipt",
            data: { facts: receipts[historyId - 1] },
          },
        };
      },
    },
    { initialRunId: runId },
    100,
    24,
  );
  assert.ok(frame().includes(`${t.requestedEffort} high`), frame());
  assert.ok(frame().includes(`${t.reportedEffort} low`), frame());
  assert.ok(frame().includes(`${t.tokens.reasoningTokens} 0`), frame());
  await press({ width: 50, height: 22 }, "RETURN");
  assert.ok(frame().includes(`${t.requestedEffort} high`), frame());
  assert.ok(frame().includes(`${t.reportedEffort} low`), frame());
  assert.ok(frame().includes(`${t.tokens.reasoningTokens} 0`), frame());
  await press("ESCAPE", "ARROW_UP", "e");
  assert.ok(
    frame().includes(`${t.requestedEffort} ${t.serviceDefault}`),
    frame(),
  );
  assert.ok(frame().includes(`${t.reportedEffort} medium`), frame());
  assert.ok(frame().includes(`${t.tokens.reasoningTokens} 58`), frame());
  await press("ESCAPE", "ARROW_UP", "RETURN");
  assert.ok(frame().includes(`${t.requestedEffort} medium`), frame());
  assert.ok(frame().includes(`${t.reportedEffort} ${t.notReported}`), frame());
  assert.ok(
    frame().includes(`${t.tokens.reasoningTokens} ${t.notReported}`),
    frame(),
  );
  await press("ESCAPE", "c");
  assert.ok(
    frame().includes(`${t.tokens.reasoningTokens}  58  (2/3)`),
    frame(),
  );
});
test("Inbox requires an explicit choice, submits the stable value, then waits", async (context) => {
  const submitted = [];
  const row = { ...state, state: { ...state, questions: [waiting] } };
  const { press, frame } = await render(context, {
    listRuns: async () => ({ entries: [row], issues: [] }),
    question: async () => ({ status: "found", runId, question: waiting }),
    answer: async (...args) => {
      submitted.push(args);
      return { status: "accepted" };
    },
  });
  assert.match(await press("ARROW_RIGHT", "b"), /Where\?/);
  await press("RETURN");
  assert.equal(submitted.length, 0);
  await press("ARROW_RIGHT", "RETURN");
  assert.deepEqual(submitted, [
    [
      questionId,
      { status: "answered", value: { kind: "option", value: "rail" } },
    ],
  ]);
  assert.ok(frame().includes(t.accepted), frame());
});
test("Inbox keeps the selected answer readable on a narrow terminal", async (context) => {
  const options = [
    { label: "傍晚在河边散步，再去附近吃饭", value: "walk" },
    { label: "下午在园林听讲解，傍晚沿河喝茶", value: "garden" },
    { label: "拍桥上车流，晚上吃本帮菜", value: "night" },
    { label: "全程公共交通，留出一小时休息", value: "rest" },
    { label: "从市中心向东走到滨江看夜景", value: "river" },
  ];
  const item = { ...waiting, question: { ...waiting.question, options } };
  const submitted = [];
  const row = { ...state, state: { ...state, questions: [item] } };
  const { press, frame } = await render(
    context,
    {
      listRuns: async () => ({ entries: [row], issues: [] }),
      question: async () => ({ status: "found", runId, question: item }),
      answer: async (_id, answer) => {
        submitted.push(answer);
        return { status: "accepted" };
      },
    },
    {},
    60,
    16,
  );
  await press("ARROW_RIGHT", "b");
  const pageDown = "\x1b[6~";
  await press(pageDown, pageDown, pageDown);
  assert.ok(frame().includes("滨江看夜景"), frame());
  for (const [index, option] of options.entries()) {
    await press("ARROW_RIGHT");
    assert.ok(frame().includes(`${index + 1}/${options.length}`), frame());
    assert.ok(frame().includes(option.label), frame());
  }
  await press("ARROW_RIGHT", "ARROW_LEFT", "ARROW_LEFT", "ARROW_LEFT");
  assert.ok(frame().includes(options[2].label), frame());
  assert.equal(submitted.length, 0);
  await press("RETURN");
  assert.deepEqual(submitted, [
    { status: "answered", value: { kind: "option", value: "night" } },
  ]);
});

test("editing a question reserves shortcut keys and preserves text on validation errors", async (context) => {
  const item = {
    ...waiting,
    question: { mode: "text", question: "Your city?" },
  };
  const submitted = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: { ...state, questions: [item] }, history };
      },
      question: async () => ({ status: "found", runId, question: item }),
      answer: async (_id, value) => {
        submitted.push(value);
        return {
          status: "pending",
          question: {
            ...item,
            issues: [{ message: "Too short", path: ["city"] }],
          },
        };
      },
    },
    { initialRunId: runId },
  );
  assert.match(frame(), /Your city/);
  await press(..."x ./[]n", "RETURN");
  assert.deepEqual(submitted, [{ status: "answered", value: "x ./[]n" }]);
  assert.match(frame(), /city Too short/);
  assert.match(frame(), /x \.\/\[\]n/);
});
const instance = {
  type: "gateway",
  instance: "team",
  name: "Company",
  config: { name: "Company", baseUrl: "https://example.org/v1" },
  baseUrl: "https://example.org/v1",
  protocol: "responses",
  status: "required",
  authMethod: "api_key",
  models: [
    {
      id: "company/review",
      name: "Reviewer",
      parameters: { reasoningEffort: { choices: ["none", "high"] } },
    },
  ],
  candidates: [],
  catalogSource: "manual",
};
const catalog = {
  providers: {
    gateway: {
      name: "My gateway",
      fields: {
        protocol: {
          type: "string",
          default: "responses",
          choices: ["responses", "chat_completions"],
          advanced: true,
        },
        baseUrl: { type: "url", required: true },
        authMethod: {
          type: "string",
          choices: ["api_key", "none"],
          default: "api_key",
        },
        projectId: { type: "string", advanced: true },
      },
      catalog: { source: "manual", allowManualIds: true, modelsByProtocol: {} },
    },
  },
};
const settings = {
  providerCatalog: async () => catalog,
  listProviders: async () => [instance],
  getSettings: async () => ({}),
  effectiveSettings: async () => ({}),
};
const model = { type: "gateway", instance: "team", model: "company/review" };
test("empty Runs guide installation only outside a project and never start or install on navigation", async (context) => {
  const calls = [];
  const api = {
    listLooms: async () => [],
    listInstallations: async () => [],
    installLoom: async () => calls.push("install"),
    startRun: async () => calls.push("run"),
  };
  const { press, frame } = await render(context, api, {}, 60, 16);
  assert.ok(frame().includes(t.chooseLoom), frame());
  assert.ok((await press("RETURN")).includes(t.installLoom), frame());
  assert.ok((await press("RETURN")).includes(t.packages.installKey), frame());
  await press("i", { paste: loom.name }, "RETURN", "ESCAPE");
  assert.deepEqual(calls, []);
});

test("empty projects explain where to enable a Loom", async (context) => {
  const project = await render(
    context,
    { listLooms: async () => [] },
    { initialProjectDir: "/work" },
  );
  assert.ok(project.frame().includes(t.enableInProject), project.frame());
  assert.ok((await project.press("RETURN")).includes(t.enableInProject));
});

test("Space commands filter actions locally and preserve text entry, search and drafts", async (context) => {
  const queries = [];
  const { press, frame, waitFor } = await render(
    context,
    {
      ...settings,
      listRuns: async (text) => {
        if (text) queries.push(text);
        return { entries: [], issues: [] };
      },
    },
    {},
    60,
    16,
  );
  await press(" ", "/");
  for (const command of ["/models", "/questions", "/runs", "/new"])
    assert.ok(frame().includes(command), frame());
  assert.ok(!frame().includes("Take notes"), frame());
  assert.ok(
    (await press(..."unknown", "RETURN")).includes(t.noResults),
    frame(),
  );
  await press("ESCAPE", " ", ..."/mo", "RETURN");
  assert.ok(frame().includes(t.purposes.default), frame());
  await press("ESCAPE", " ", ..."/questions", "RETURN");
  assert.ok(frame().includes(t.noQuestions), frame());
  await press("ESCAPE", " ", ..."/new", "RETURN");
  assert.match(frame(), /Take notes/);
  const input = "/models /tmp/会议 记录.txt";
  await press(
    "RETURN",
    "RETURN",
    { paste: input },
    "ESCAPE",
    " ",
    ..."/models",
    "RETURN",
  );
  assert.ok(frame().includes(t.purposes.default), frame());
  assert.ok((await press("ESCAPE")).includes(input), frame());
  await press(" ", ..."/runs", "RETURN");
  assert.ok(frame().includes(t.empty), frame());
  assert.deepEqual(queries, []);
  await press("/", { paste: "/models" });
  await waitFor(() => assert.deepEqual(queries, ["/models"]));
});

test("Settings selects an exact model and effort and separately confirms clearing it", async (context) => {
  const writes = [];
  const global = { scope: "global" };
  let current;
  const { press, frame } = await render(
    context,
    {
      ...settings,
      listProviders: async () => [{ ...instance, status: "authorized" }],
      getSettings: async () => (current ? { coding: current } : {}),
      effectiveSettings: async () =>
        current ? { coding: { source: "global", model: current } } : {},
      setModel: async (input) => {
        writes.push(input);
        current = input.model;
      },
    },
    {},
    60,
    18,
  );
  await press(" ", ..."settings", "RETURN", "END");
  assert.deepEqual(Object.keys(t.purposes), ["default", "reasoning", "coding"]);
  assert.ok(frame().includes(t.purposes.coding), frame());
  await press("RETURN", "/", ..."company/review", "RETURN");
  assert.match(frame(), /Reviewer/);
  await press("RETURN", "e", "ARROW_DOWN", "ARROW_DOWN", "RETURN");
  assert.deepEqual(writes, []);
  await press("y");
  assert.deepEqual(
    writes,
    [
      {
        ...global,
        purpose: "coding",
        model: { ...model, options: { reasoningEffort: "none" } },
      },
    ],
    frame(),
  );
  assert.match(frame(), /Reviewer · none/);
  await press("r", "RETURN");
  assert.equal(writes.length, 1);
  await press("r", "y");
  assert.deepEqual(
    writes[1],
    { ...global, purpose: "coding", model: null },
    frame(),
  );
});
test("Explorer m edits a standalone Loom without submitting the existing Setup draft", async (context) => {
  const writes = [];
  const calls = [];
  const target = {
    ...loaded,
    requiredPurposes: ["reasoning"],
    missingPurposes: ["reasoning"],
  };
  const { press, frame } = await render(
    context,
    {
      ...settings,
      listProviders: async () => [{ ...instance, status: "authorized" }],
      resolveLoom: async () =>
        writes.length
          ? {
              ...target,
              missingPurposes: [],
              effectiveModels: { reasoning: { source: "loom", model } },
            }
          : { ...target, effectiveModels: {} },
      setModel: async (request) => writes.push(request),
      startRun: async (...args) => {
        calls.push(args);
        return { runId };
      },
    },
    { initialLoom: target },
  );
  await press("RETURN", "RETURN", ..."draft m x[] ", "ESCAPE", "ESCAPE", "m");
  assert.ok(frame().includes(t.loomModels), frame());
  assert.ok(frame().includes(`› ${t.purposes.reasoning} *`), frame());
  await press("RETURN", "RETURN", "y", "ESCAPE", "RETURN");
  assert.deepEqual(
    writes,
    [{ scope: "loom", loom, purpose: "reasoning", model }],
    frame(),
  );
  assert.match(frame(), /draft m x\[\]/);
  assert.ok(!frame().includes(t.missingPurposes), frame());
  assert.equal(calls.length, 0);
  await press("TAB", "RETURN");
  assert.equal(calls[0][1].input.topic, "draft m x[] ");
});
test("project Run model shortcut restores inherited settings without editing a same-name package", async (context) => {
  const projectDir = "/tmp/project";
  const binding = { ...loom, source: "npm-global", projectDir };
  const writes = [];
  const { press, frame } = await render(context, {
    ...settings,
    listRuns: async () => ({
      entries: [{ ...state, loom: binding }],
      issues: [],
    }),
    resolveLoom: async () => ({
      ...loaded,
      loom: binding,
      requiredPurposes: ["coding"],
    }),
    effectiveSettings: async ({ scope }) => ({
      coding: {
        source: scope === "global" || writes.length ? "global" : "project",
        model,
      },
    }),
    getSettings: async () => ({ coding: model }),
    setModel: async (input) => writes.push(input),
  });
  await press("m");
  assert.ok(frame().includes(t.projectModels), frame());
  assert.match(frame(), /\/tmp\/project/);
  await press("r", "y");
  assert.deepEqual(
    writes,
    [{ scope: "project", projectDir, purpose: "coding", model: null }],
    frame(),
  );
  assert.ok(frame().includes(t.modelSource.global), frame());
});
test("template-generated provider form keeps typing isolated and only saves explicit values", async (context) => {
  const writes = [];
  const removed = [];
  let records = [];
  const { press, frame } = await render(context, {
    ...settings,
    listProviders: async () => records,
    saveProvider: async (input) => {
      writes.push(input);
      const item = {
        ...instance,
        instance: input.instance,
        config: input.config,
        status: "none",
        authMethod: "none",
      };
      records = [item];
      return item;
    },
    removeProvider: async (input) => {
      removed.push(input);
      records = [];
    },
  });
  await press(" ", ..."settings", "RETURN", "TAB", "n", "RETURN", "s");
  assert.ok(frame().includes(t.required), frame());
  await press(
    "RETURN",
    ..."x m s./[]",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    ..."local",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    { paste: "http://127.0.0.1:8080/v1" },
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    "s",
  );
  const config = {
    name: "x m s./[]",
    baseUrl: "http://127.0.0.1:8080/v1",
    authMethod: "none",
  };
  assert.deepEqual(
    writes[0],
    { type: "gateway", instance: "local", create: true, config },
    frame(),
  );
  await press("m", "n", { paste: "team/my-local-model" }, "RETURN", "s");
  assert.deepEqual(
    writes[1].config,
    { ...config, models: { "team/my-local-model": {} } },
    frame(),
  );
  assert.deepEqual(writes[1].previous, config);
  await press("x", " ", "RETURN");
  assert.equal(removed.length, 0, frame());
  await press("x", "y");
  assert.deepEqual(
    removed,
    [{ type: "gateway", instance: "local", previous: writes[1].config }],
    frame(),
  );
});
test("connection edits keep handwritten defaults and hints, and authorization defaults to cancel", async (context) => {
  const writes = [];
  const config = {
    ...instance.config,
    protocol: "responses",
    modelHints: { "my-id": { name: "My model" } },
  };
  const { press, frame } = await render(context, {
    ...settings,
    listProviders: async () => [{ ...instance, config }],
    saveProvider: async (input) => {
      writes.push(input);
      return instance;
    },
    authorizeProvider: async () =>
      assert.fail("Cancellation must not start a Provider prompt"),
  });
  await press(" ", ..."settings", "RETURN", "ARROW_RIGHT", "a");
  assert.ok(frame().includes(t.loginConfirm.slice(0, 10)), frame());
  await press(
    "RETURN",
    "RETURN",
    "RETURN",
    "ARROW_DOWN",
    "ARROW_DOWN",
    "ARROW_DOWN",
    "RETURN",
  );
  assert.ok(frame().includes(t.fields.projectId), frame());
  await press("ARROW_DOWN", "ARROW_DOWN", "RETURN", ..."team", "RETURN", "s");
  assert.deepEqual(writes, []);
  await press("y");
  assert.deepEqual(
    writes,
    [
      {
        type: "gateway",
        instance: "team",
        previous: config,
        create: false,
        config: { ...config, projectId: "team" },
      },
    ],
    frame(),
  );
});
test("Kernel panel binds confirmation to the displayed instance and Enter keeps it running", async (context) => {
  const calls = [];
  const { press, frame } = await render(context, {
    service: async (action, ...args) => {
      if (action !== "status") calls.push([action, ...args]);
      return { info, active: [state] };
    },
  });
  await press("s", "RETURN");
  assert.match(frame(), /live-instance/);
  await press("RETURN");
  assert.deepEqual(calls, []);
  await press("RETURN", "y");
  assert.deepEqual(calls, [["stop", true, info.instanceId]]);
});

const ended = {
  ...state,
  phase: "finished",
  status: { kind: "ended", reason: "completed" },
};
const result = {
  runId,
  status: ended.status,
  workDir: "/tmp/example",
  files: [{ path: "/tmp/example/report.md", change: "created" }],
  outputs: { status: "none", issues: [], current: {}, result: {} },
  value: false,
};
test("summary leaves business items, data and separate file receipts to one scrollable view", async (context) => {
  const value = outcome({
    summary: "Review required",
    items: [{ label: "Draft", text: "Needs edits", path: "unconfirmed.md" }],
    data: { approved: false, total: 0 },
  });
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: ended,
          history,
          outcome: {
            ...result,
            value,
            files: [
              ...result.files,
              { path: "/tmp/translated.md", change: "overwritten" },
            ],
          },
        };
      },
    },
    { initialRunId: runId },
    130,
    32,
  );
  assert.match(frame(), /Review required/);
  assert.match(frame(), /\(2\) {2}report.md/);
  assert.doesNotMatch(
    frame(),
    /unconfirmed|translated|approved|Working directory/,
  );
  assert.ok(!frame().includes(t.context), frame());
  await press("RETURN");
  for (const text of [
    t.business,
    t.businessPath,
    "unconfirmed.md",
    '"approved": false',
    '"total": 0',
    t.delivery,
    t.written,
    t.overwritten,
    "translated.md",
    t.check,
    t.workDir,
  ])
    assert.ok(frame().includes(text), frame());
  assert.doesNotMatch(await press("ESCAPE"), /unconfirmed/);
  assert.match(await press("o"), /unconfirmed/);
  assert.doesNotMatch(await press("f"), /unconfirmed/);
  assert.match(await press("ESCAPE"), /unconfirmed/);
  assert.ok((await press("ESCAPE", "c")).includes(t.context), frame());
  assert.ok((await press("TAB")).includes(`› ${t.context}`), frame());
});

test("a long failure still shows the failed step, actual receipt and incomplete output on a small screen", async (context) => {
  const status = { kind: "ended", reason: "failed" };
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: { ...ended, status },
          history,
          outcome: {
            ...result,
            status,
            value: undefined,
            failedStep: "publish",
            error: { message: "Write failed. ".repeat(50) },
            outputs: {
              ...result.outputs,
              status: "incomplete",
              issues: [
                {
                  name: "invoice",
                  reason: "missing",
                  path: "/work/invoice.txt",
                },
                {
                  name: "receipt",
                  reason: "missing",
                  path: "/work/receipt.txt",
                },
              ],
            },
          },
        };
      },
    },
    { initialRunId: runId },
    44,
    14,
  );
  for (const text of [
    "publish",
    "Write failed",
    "report.md",
    t.incompleteCheck,
    "invoice",
  ])
    assert.ok(frame().includes(text), frame());
  await press({ width: 112, height: 40 }, "RETURN");
  assert.match(frame(), /receipt\.txt/);
  assert.ok(frame().includes(t.noValue), frame());
  await press("ESCAPE", "f");
  assert.match(frame(), /report\.md/);
  assert.doesNotMatch(frame(), /invoice\.txt/);
});

test("the result distinguishes missing values from JSON scalars, arbitrary objects and unrecognized formats", async (context) => {
  let value;
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: ended,
          history,
          outcome: { ...result, value, files: [] },
        };
      },
    },
    { initialRunId: runId },
  );
  assert.ok(frame().includes(t.noValue), frame());
  for (value of [
    null,
    false,
    0,
    "",
    [1, 2],
    { summary: "sample", format: "other", success: false },
  ]) {
    await press("u");
    assert.ok(frame().includes(JSON.stringify(value)), frame());
    assert.ok(!frame().includes(t.noValue), frame());
  }
});

test("a completed business result can explain why no file was delivered", async (context) => {
  const value = outcome({
    summary: "Agenda only",
    data: { delivered: false, reason: "not_meeting" },
  });
  const { frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: ended,
          history,
          outcome: { ...result, value, files: [] },
        };
      },
    },
    { initialRunId: runId },
  );
  assert.ok(frame().includes(t.completed), frame());
  assert.ok(frame().includes(common.noDelivery), frame());
  assert.match(frame(), /Agenda only/);
});

test("narrow results distinguish a business path from a file receipt", async (context) => {
  const value = outcome({
    summary: "No minutes",
    items: [{ label: "Expected", path: "minutes.md" }],
  });
  const { frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: ended,
          history,
          outcome: { ...result, value, files: [] },
        };
      },
    },
    { initialRunId: runId },
    60,
    16,
  );
  assert.ok(frame().includes(common.noDelivery), frame());
  assert.match(frame(), /No minutes/);
  assert.ok(!frame().includes(t.filesKey), frame());
});
test("a completed Run keeps false and opens only the selected recorded file", async (context) => {
  const calls = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: ended, history, outcome: result };
      },
      locateFile: async (...args) => {
        calls.push(["locate", ...args]);
        return { status: "available", path: args[1] };
      },
      openFile: async (...args) => {
        calls.push(["open", ...args]);
      },
    },
    { initialRunId: runId },
    60,
    18,
  );
  assert.match(frame(), /false/);
  assert.ok(frame().includes(`${t.filesKey} (1)  report.md`), frame());
  await press("f", "RETURN");
  assert.ok(
    frame().includes(`${t.available}  ${result.files[0].path}`),
    frame(),
  );
  for (const hint of [t.locate, t.openKey, t.more])
    assert.ok(frame().includes(hint), frame());
  assert.ok(!frame().includes(t.resultKey), frame());
  await press("o");
  assert.deepEqual(calls, [
    ["locate", runId, result.files[0].path],
    ["open", runId, result.files[0].path],
  ]);
});
test("Workflow details distinguish the current round from committed work", async (context) => {
  const { frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: {
            ...state,
            entryKind: "workflow",
            workflow: {
              current: "extract",
              label: "Read",
              next: "extract",
              loop: {
                name: "batches",
                label: "Import",
                index: 7,
                total: 19,
                completed: 7,
              },
            },
          },
          history,
        };
      },
    },
    { initialRunId: runId },
    160,
    40,
  );
  assert.match(frame(), /Import\s+.*8.*7\/19/);
  assert.match(frame(), /Read/);
});
test("a failed Workflow can request explicit resume of the same ID with names only", async (context) => {
  const failed = {
    ...ended,
    entryKind: "workflow",
    status: { kind: "ended", reason: "failed" },
    workflow: { next: "format" },
    resumeReason: "failure",
  };
  const calls = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield {
          state: failed,
          history,
          outcome: {
            ...result,
            status: failed.status,
            error: { message: "Failed" },
          },
        };
      },
      previewResume: async () => ({ effortPlan: [] }),
      resume: async (...args) => {
        calls.push(args);
        return { runId };
      },
    },
    { initialRunId: runId },
  );
  assert.match(await press("r"), /format/);
  await press("RETURN");
  assert.equal(calls.length, 0);
  await press("r", "e", ..."token", "RETURN", "y");
  assert.deepEqual(calls, [[runId, ["token"], undefined]], frame());
});
test("Workflow controls keep paused Runs open and require confirmation to give up continuation", async (context) => {
  const calls = [];
  let current = {
    ...state,
    entryKind: "workflow",
    workflow: { next: "review" },
  };
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: current, history };
      },
      async pause(id) {
        calls.push(["pause", id]);
        current = {
          ...current,
          phase: "paused",
          pause: { type: "user" },
          resumeReason: "pause",
        };
      },
      async previewResume() {
        return { effortPlan: [] };
      },
      async resume(id) {
        calls.push(["resume", id]);
        current = {
          ...ended,
          entryKind: "workflow",
          workflow: { next: "review" },
          resumeReason: "failure",
          status: { kind: "ended", reason: "failed" },
        };
      },
      async abandon(id) {
        calls.push(["abandon", id]);
        current = {
          ...current,
          resumeAbandonedAt: at,
          resumeReason: undefined,
        };
      },
    },
    { initialRunId: runId },
  );
  assert.ok((await press("p")).includes(t.confirmPause), frame());
  await press("RETURN");
  assert.deepEqual(calls, []);
  await press("p", "y");
  assert.ok(
    frame().includes(t.resumeKey) && frame().includes(t.cancelKey),
    frame(),
  );
  assert.ok(frame().includes(t.userPause), frame());
  await press({ width: 46, height: 24 });
  for (const hint of [t.resumeKey, t.cancelKey, t.more])
    assert.ok(frame().includes(hint), frame());
  assert.ok(!frame().includes(t.rerunKey), frame());
  assert.ok((await press(".")).includes(t.rerunKey), frame());
  await press("ESCAPE", "r", "y");
  assert.ok(frame().includes(t.abandonKey), frame());
  await press("b", "n");
  assert.deepEqual(calls, [
    ["pause", runId],
    ["resume", runId],
  ]);
  await press("b", "y", "r");
  assert.deepEqual(calls.at(-1), ["abandon", runId]);
  assert.ok(frame().includes(t.resumeAbandoned), frame());
  assert.ok(!frame().includes(t.resumeKey), frame());
});
test("multi-choice answers submit stable IDs and only on explicit confirmation", async (context) => {
  const item = {
    ...waiting,
    question: { ...waiting.question, mode: "multiple", allowCustom: true },
  };
  const submissions = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: { ...state, questions: [item] }, history };
      },
      question: async () => ({ status: "found", runId, question: item }),
      answer: async (_id, value) => {
        submissions.push(value);
        return { status: "accepted" };
      },
    },
    { initialRunId: runId },
  );
  await press("RETURN", "ARROW_DOWN", "RETURN");
  assert.equal(submissions.length, 0);
  await press("ARROW_DOWN", "RETURN");
  assert.deepEqual(
    submissions,
    [
      {
        status: "answered",
        value: [
          { kind: "option", value: "rail" },
          { kind: "option", value: "walk" },
        ],
      },
    ],
    frame(),
  );
});
test("a new Run from history can edit one field without copying JSON or resubmitting", async (context) => {
  const calls = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: ended, history, outcome: result };
      },
      historyDetail: async () => ({
        status: "found",
        entry: {
          type: "created",
          data: { ...state, input: { topic: "agenda" }, workDirSource: "run" },
        },
      }),
      startRun: async (_target, request) => {
        calls.push(request);
        return { runId: "new" };
      },
    },
    { initialRunId: runId },
  );
  await press("n");
  assert.match(frame(), /topic.*agenda/);
  await press("RETURN", "END", ..." v2", "RETURN", "TAB");
  assert.deepEqual(calls, []);
  await press("RETURN");
  assert.deepEqual(
    calls.map((call) => ({ ...call.input })),
    [{ topic: "agenda v2" }],
  );
});

test("opening new Run from history keeps false and does not resubmit automatically", async (context) => {
  const calls = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: ended, history, outcome: result };
      },
      historyDetail: async () => ({
        status: "found",
        entry: {
          type: "created",
          data: {
            ...state,
            input: false,
            workDirSource: "run",
            workDir: "/old",
          },
        },
      }),
      startRun: async (...args) => {
        calls.push(args);
        return { runId: "new" };
      },
    },
    { initialRunId: runId },
  );
  await press("n");
  assert.ok(frame().includes(t.setup), frame());
  assert.match(frame(), /false/);
  assert.equal(calls.length, 0);
  await press("TAB", "RETURN");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], { input: false, envNames: [] });
});
test("New Run checks both the build and its installed dependencies before prefilling history", async (context) => {
  const original = { ...loom, buildId: "build", installationId: "tree" };
  let current = original;
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: { ...ended, loom: original }, history, outcome: result };
      },
      resolveLoom: async () => ({ ...loaded, loom: current }),
      historyDetail: async () => ({
        status: "found",
        entry: { type: "created", data: { ...state, input: "old input" } },
      }),
    },
    { initialRunId: runId },
  );
  for (const change of [
    { buildId: "rebuilt" },
    { installationId: "changed" },
  ]) {
    current = { ...original, ...change };
    await press("n");
    assert.ok(frame().includes(t.bindingChanged.slice(0, 10)), frame());
    assert.doesNotMatch(frame(), /old input/);
  }
  current = { ...original };
  assert.match(await press("n"), /old input/);
});
test("the workspace cancels obsolete requests and preserves live search while opening a receipt", async (context) => {
  const searches = [];
  const details = [];
  const { press, frame, waitFor } = await render(context, {
    listRuns: async (text, signal) => {
      searches.push({ text, signal });
      return {
        entries: text
          ? [
              {
                ...state,
                hits: [
                  {
                    source: "receipt",
                    questionId,
                    historyId: 3,
                    excerpt: "Recorded",
                  },
                ],
              },
            ]
          : [],
        issues: [],
      };
    },
    historyDetail: async (input) => {
      details.push(input);
      return {
        status: "found",
        entry: { type: "answer", data: "Accepted text" },
      };
    },
  });
  await press("/", "a");
  await waitFor(() => assert.equal(searches.at(-1)?.text, "a"));
  const first = searches.at(-1);
  await press("b");
  await waitFor(() => assert.equal(searches.at(-1)?.text, "ab"));
  assert.equal(first.signal.aborted, true);
  assert.match(frame(), /Recorded/);
  await press("RETURN", "RETURN");
  assert.deepEqual(details, [{ runId, historyId: 3 }], frame());
  assert.match(frame(), /Accepted text/);
});
test("partial pages report progress without counts and refresh keeps the last complete selection", async (context) => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  let count = 0;
  const earlier = {
    ...state,
    displayName: "Earlier",
    runId: "20000000-0000-4000-8000-000000000001",
  };
  const later = {
    ...state,
    displayName: "Later",
    runId: "20000000-0000-4000-8000-000000000002",
  };
  const { press, frame, resolve } = await render(context, {
    listRuns: async (_text, _signal, progress) => {
      count++;
      progress({ entries: [earlier], issues: [] });
      return count === 1 ? first.promise : second.promise;
    },
  });
  assert.ok(frame().includes(t.loadedCount), frame());
  assert.ok(frame().includes(`${t.all} …`), frame());
  assert.ok(!frame().includes(t.empty), frame());
  assert.match(frame(), /Earlier/);
  await press("ARROW_RIGHT");
  assert.ok(!frame().includes(t.noResults), frame());
  await press("ARROW_LEFT");
  await resolve(first, { entries: [earlier, later], issues: [] });
  assert.ok(frame().includes(`${t.all} 2`), frame());
  await press("ARROW_DOWN", "u");
  assert.match(frame(), /› Later/);
  assert.ok(!frame().includes(t.loadedCount), frame());
  await resolve(second, { entries: [later, earlier], issues: [] });
  assert.match(frame(), /› Later/);
});
test("exact question IDs bypass list search and open the intended question", async (context) => {
  const reads = [];
  const { press, frame } = await render(context, {
    question: async (id) => {
      reads.push(id);
      return { status: "found", runId, question: waiting };
    },
    async *watch(id) {
      reads.push(id);
      yield { state: { ...state, questions: [waiting] }, history };
    },
    listRuns: async (text) => {
      assert.equal(text, undefined);
      return { entries: [], issues: [] };
    },
  });
  await press(" ", { paste: questionId }, "RETURN");
  assert.deepEqual(reads, [questionId, runId], frame());
  assert.match(frame(), /Where\?/);
});
test("narrow and wide windows keep Tab focus and paste wide characters into a single field", async (context) => {
  const calls = [];
  const { press, frame } = await render(
    context,
    {
      startRun: async (_, request) => {
        calls.push(request);
        return { runId };
      },
    },
    { initialLoom: loaded },
    60,
    18,
  );
  await press(
    "RETURN",
    "RETURN",
    { paste: "上海 中文 test" },
    { width: 144, height: 40 },
  );
  assert.match(frame(), /上海 中文 test/);
  await press("TAB", "RETURN", "TAB");
  assert.equal(calls[0].input.topic, "上海 中文 test");
  assert.ok(frame().includes(`› ${t.context}`), frame());
  await press("TAB");
  assert.ok(frame().includes(`› ${t.interaction}`), frame());
  await press({ width: 60, height: 18 }, "TAB");
  assert.ok(frame().includes(`› ${t.history}`), frame());
});
test("closing the detail view aborts observation without cancelling the Run", async (context) => {
  let signal;
  const { press } = await render(
    context,
    {
      async *watch(_id, controller) {
        signal = controller;
        yield { state, history };
        await new Promise((resolve) =>
          controller.addEventListener("abort", resolve, { once: true }),
        );
      },
      cancel: async () => assert.fail("Escape is not cancellation"),
    },
    { initialRunId: runId },
  );
  assert.equal(signal.aborted, false);
  await press("ESCAPE");
  assert.equal(signal.aborted, true);
});

test("an exact closed question opens its accepted answer, skipping the prompt and invalid attempts", async (context) => {
  const opened = [];
  const { press, frame } = await render(context, {
    question: async () => ({
      status: "found",
      runId,
      question: { ...waiting, status: "answered" },
    }),
    async *watch() {
      yield {
        state,
        history: [
          ...history,
          {
            historyId: 3,
            runId,
            at,
            type: "question",
            questionId,
            status: "pending",
          },
          {
            historyId: 4,
            runId,
            at,
            type: "answer",
            questionId,
            status: "pending",
            submission: "answered",
          },
          {
            historyId: 5,
            runId,
            at,
            type: "answer",
            questionId,
            status: "accepted",
            submission: "answered",
          },
        ],
      };
    },
    historyDetail: async (input) => {
      opened.push(input);
      return { status: "found", entry: { data: "Closed question receipt" } };
    },
  });
  await press(" ", { paste: questionId }, "RETURN");
  assert.deepEqual(opened, [{ runId, historyId: 5 }]);
  assert.match(frame(), /Closed question receipt/);
});

const account = {
  ...instance,
  authMethod: "chatgpt_oauth",
  status: "authorized",
  catalogSource: "account",
  catalogStatus: "not_loaded",
  models: [],
};
const accountSettings = {
  ...settings,
  providerCatalog: async () => ({
    providers: {
      gateway: {
        ...catalog.providers.gateway,
        catalog: {
          source: "account",
          allowManualIds: false,
          modelsByProtocol: {},
        },
      },
    },
  }),
};

test("explicit account sync uses Kernel selections, including an empty replacement", async (context) => {
  const queries = [];
  const writes = [];
  let info = account;
  const { press, frame } = await render(context, {
    ...accountSettings,
    listProviders: async (query) => {
      if (query?.refresh) {
        queries.push(query);
        info = {
          ...account,
          catalogStatus: "synced",
          models: instance.models,
          candidates: instance.models,
        };
      }
      return [info];
    },
    setModel: async (input) => {
      writes.push(input);
      info = { ...account, catalogStatus: "synced" };
    },
  });
  await press(" ", ..."settings", "RETURN", "TAB");
  assert.ok(frame().includes(t.catalogStatus.not_loaded), frame());
  await press("RETURN", "END", "ARROW_UP");
  assert.deepEqual(queries, []);
  await press("RETURN");
  assert.ok(frame().includes(t.catalogStatus.synced), frame());
  await press("u", "TAB", "RETURN");
  assert.match(frame(), /Reviewer/);
  await press("RETURN", "y", "RETURN");
  assert.ok(frame().includes(t.noModels), frame());
  assert.doesNotMatch(frame(), /Reviewer/);
  await press("ESCAPE", "TAB");
  assert.ok(frame().includes(t.emptyCatalog), frame());
  assert.deepEqual(queries, [
    { type: "gateway", instance: "team", refresh: true },
  ]);
  assert.deepEqual(writes, [{ scope: "global", purpose: "default", model }]);
});

test("authorizing an account syncs only that instance once and rereads all connections locally", async (context) => {
  const actions = [];
  let current = { ...account, status: "required" };
  const { press, frame, renderer } = await render(context, {
    ...accountSettings,
    authorizeProvider: async (...args) => {
      actions.push(args);
      current = account;
    },
    listProviders: async (query) => {
      if (query?.refresh) {
        actions.push(query);
        current = {
          ...account,
          catalogStatus: "synced",
          models: instance.models,
          candidates: instance.models,
        };
        return [current];
      }
      return [
        current,
        {
          ...account,
          instance: "other",
          catalogStatus: "error",
          catalogError: "Offline",
        },
      ];
    },
  });
  context.mock.method(renderer, "suspend", async () => actions.push("suspend"));
  context.mock.method(renderer, "resume", async () => actions.push("resume"));
  await press(" ", ..."settings", "RETURN", "TAB", "a", "y", "u");
  assert.deepEqual(
    actions,
    [
      "suspend",
      ["gateway", "team", "login"],
      "resume",
      { type: "gateway", instance: "team", refresh: true },
    ],
    frame(),
  );
  assert.ok(frame().includes(t.catalogStatus.synced), frame());
  assert.ok(frame().includes(t.catalogStatus.error), frame());
  await press("TAB", "RETURN");
  assert.match(frame(), /Reviewer/);
});

test("account refresh failures keep user selections, flag unavailable entries and never turn hints into model IDs", async (context) => {
  const writes = [];
  const pinned = { retired: { name: "Old model" } };
  const hints = { retired: { name: "Old hint" }, other: {} };
  let info = {
    ...account,
    config: { models: pinned },
    catalogStatus: "stale",
    catalogError: "Refresh timed out",
    candidates: instance.models,
  };
  const { press, frame } = await render(context, {
    ...accountSettings,
    listProviders: async () => [info],
    saveProvider: async (input) => {
      writes.push(input);
      return info;
    },
  });
  await press(" ", ..."settings", "RETURN", "TAB", "m");
  assert.ok(frame().includes(t.catalogStatus.stale), frame());
  assert.match(frame(), /Refresh timed out/);
  assert.ok(frame().includes(`[✓] Old model · ${t.unavailable}`), frame());
  await press("s");
  assert.deepEqual(writes, []);
  await press("ESCAPE");
  info = {
    ...account,
    config: { modelHints: hints },
    catalogStatus: "error",
    catalogError: "Offline",
  };
  await press("u", "m");
  assert.ok(frame().includes(t.catalogStatus.error), frame());
  assert.match(frame(), /Offline/);
  assert.doesNotMatch(frame(), /Old hint|Reviewer/);
  await press("s");
  assert.deepEqual(writes, []);
});

test("switching from catalog to a subset preserves the enabled model's handwritten metadata", async (context) => {
  const writes = [];
  const hints = { "company/review": { name: "Custom reviewer" } };
  const { press, frame } = await render(context, {
    ...settings,
    providerCatalog: async () => ({
      providers: {
        gateway: {
          ...catalog.providers.gateway,
          catalog: {
            source: "shared",
            allowManualIds: true,
            modelsByProtocol: {},
          },
        },
      },
    }),
    listProviders: async () => [
      {
        ...instance,
        config: { ...instance.config, modelHints: hints },
        catalogSource: "shared",
        candidates: [...instance.models, { id: "other" }],
      },
    ],
    saveProvider: async (input) => {
      writes.push(input);
      return instance;
    },
  });
  await press(
    " ",
    ..."settings",
    "RETURN",
    "TAB",
    "m",
    "ARROW_DOWN",
    "ARROW_DOWN",
    "RETURN",
    "s",
  );
  assert.deepEqual(writes, []);
  await press("y");
  assert.deepEqual(
    writes[0].config,
    { ...instance.config, models: hints },
    frame(),
  );
});

test("Settings distinguishes automatic effort, forcing service default, and fixed none", async (context) => {
  const writes = [];
  const { press, frame } = await render(context, {
    ...settings,
    listProviders: async () => [{ ...instance, status: "authorized" }],
    getSettings: async () => (writes.length ? { default: writes.at(-1) } : {}),
    setModel: async ({ model }) => writes.push(model),
    effectiveSettings: async () =>
      writes.length
        ? { default: { source: "global", model: writes.at(-1) } }
        : {},
  });
  await press(" ", ..."settings", "RETURN", "RETURN", "RETURN", "e");
  assert.ok(frame().includes(t.automatic), frame());
  assert.ok(frame().includes(t.modelDefault), frame());
  await press("ARROW_DOWN", "RETURN", "y");
  assert.deepEqual(writes[0], { ...model, options: { reasoningEffort: null } });
  assert.ok(frame().includes(t.serviceDefault), frame());
  await press("e", "HOME", "RETURN", "y");
  assert.deepEqual(writes[1], model);
  assert.ok(frame().includes(t.automatic), frame());
});

const reviewPlan = [
  {
    step: "review",
    modelPurpose: "reasoning",
    suggestion: { source: "agent", value: "medium" },
    choices: ["low", "medium"],
    effective: { source: "agent", value: "medium" },
  },
  {
    step: "recheck",
    modelPurpose: "reasoning",
    suggestion: { source: "step", value: "high" },
    choices: ["low", "high"],
    effective: { source: "step", value: "high" },
  },
];
const withReview = {
  ...loaded,
  entryKind: "workflow",
  requiredPurposes: ["reasoning"],
  effectiveModels: { reasoning: { source: "project", model } },
  effortPlan: reviewPlan,
};
const low = { mode: "fixed", value: "low" };
const high = { mode: "fixed", value: "high" };

test("Setup groups missing purposes by Step, falling back to a compact list", async (context) => {
  const requirements = ["default", "reasoning", "reasoning"];
  const target = {
    ...withReview,
    requiredPurposes: requirements,
    missingPurposes: requirements,
    effectiveModels: {},
    effortPlan: requirements.map((modelPurpose, index) => ({
      modelPurpose,
      step: ["write", "review", "recheck"][index],
      issue: "missing_model",
      effective: { source: "service_default" },
    })),
  };
  const { press, frame } = await render(
    context,
    { resolveLoom: async () => target },
    { initialLoom: target },
  );
  await press("RETURN");
  assert.match(frame(), /review · recheck/);
  assert.ok(frame().includes(t.preflight.shared), frame());
  assert.ok(!frame().includes(t.effortIssues.missing_model), frame());
  await press({ width: 42, height: 14 });
  assert.ok(frame().includes(t.modelsKey), frame());
  await press({ width: 50, height: 18 }, "RETURN", ..."draft", "TAB");
  assert.ok(
    frame().includes(`${t.purposes.default} / ${t.purposes.reasoning}`),
    frame(),
  );
  assert.ok(frame().includes(`› ▶ ${t.preflight.configure}`), frame());
});

test("Setup checks only referenced connections once and never fetches the live catalog", async (context) => {
  const target = {
    ...withReview,
    requiredPurposes: ["default", "reasoning"],
    effectiveModels: {
      default: { source: "global", model: { ...model, model: "writer" } },
      reasoning: { source: "loom", model },
      coding: { source: "global", model: { ...model, instance: "unused" } },
    },
  };
  const checks = [];
  const { press, frame } = await render(
    context,
    {
      resolveLoom: async () => target,
      listProviders: async (query) => {
        checks.push(query);
        return [{ ...account, status: "required" }];
      },
    },
    { initialLoom: target },
    50,
    18,
  );
  assert.deepEqual(checks, []);
  await press("RETURN");
  assert.deepEqual(checks, [{ type: "gateway", instance: "team" }]);
  assert.ok(frame().includes(t.authState.required), frame());
  assert.ok(frame().includes(t.preflight.authorize), frame());
  assert.ok(!frame().includes(t.missingPurposes), frame());
});

test("returning to Setup waits for the same build and keeps the draft on a failed recheck", async (context) => {
  const pinned = { ...withReview, loom: { ...loom, buildId: "original" } };
  let preview = pinned;
  const delayed = Promise.withResolvers();
  const requests = [];
  const { press, frame, resolve } = await render(
    context,
    {
      ...settings,
      resolveLoom: async () => preview,
      listProviders: async () => [account],
      startRun: async (_, request) => {
        requests.push(request);
        return { runId };
      },
    },
    { initialLoom: pinned },
  );
  await press("RETURN", "RETURN", ..."my topic", "ESCAPE", "m");
  preview = delayed.promise;
  await press("ESCAPE", "TAB", "RETURN");
  assert.ok(frame().includes(t.loading), frame());
  assert.deepEqual(requests, []);
  await resolve(delayed, { ...pinned, loom: { ...loom, buildId: "other" } });
  assert.ok(frame().includes(t.bindingChanged.slice(0, 10)), frame());
  assert.ok(frame().includes(t.preflight.retry), frame());
  preview = pinned;
  await press("RETURN");
  assert.match(frame(), /my topic/);
  assert.deepEqual(requests, []);
  await press("TAB", "RETURN");
  assert.deepEqual(structuredClone(requests), [
    { input: { topic: "my topic" }, envNames: [] },
  ]);
});

test("a missing Run receipt takes priority when authorization changes during Setup", async (context) => {
  let status = "authorized";
  let calls = 0;
  const { press, frame } = await render(
    context,
    {
      ...settings,
      resolveLoom: async () => withReview,
      listProviders: async () => [{ ...account, status }],
      startRun: async () => {
        calls++;
        throw new SubmissionUnknownError(
          "1082aebc-63b1-4424-893e-47a432dee0fe",
        );
      },
    },
    { initialLoom: withReview },
  );
  await press("RETURN", "TAB", "RETURN", "m");
  status = "required";
  await press("ESCAPE");
  assert.ok(frame().includes(t.review), frame());
  assert.ok(frame().includes(t.unknown.slice(0, 10)), frame());
  await press("TAB", "RETURN");
  assert.ok(frame().includes(t.empty), frame());
  assert.equal(calls, 1);
});

test("Setup previews the Kernel plan, intersects levels and sends Run and Step choices outside input", async (context) => {
  const launches = [],
    previews = [];
  const { press, frame } = await render(
    context,
    {
      ...settings,
      listProviders: async () => [{ ...instance, status: "authorized" }],
      resolveLoom: async ({ reasoningEffort }) => {
        previews.push(reasoningEffort);
        return {
          ...withReview,
          effortPlan: reasoningEffort?.all
            ? [
                {
                  ...reviewPlan[0],
                  choice: { source: "run", ...low },
                  effective: { source: "run", value: "low" },
                },
                reviewPlan[1],
              ]
            : reviewPlan,
        };
      },
      startRun: async (_, request) => {
        launches.push(request);
        return { runId };
      },
    },
    { initialLoom: withReview },
  );
  await press("RETURN", "RETURN", ..."f m draft", "ESCAPE", "f");
  assert.ok(frame().includes(t.allAgents), frame());
  assert.ok(frame().includes(t.effortSources.agent), frame());
  assert.ok(frame().includes(t.effortSources.step), frame());
  await press("RETURN");
  assert.match(frame(), /low/);
  assert.doesNotMatch(frame(), /medium|high/);
  await press("END", "RETURN");
  assert.deepEqual(previews.at(-1), { all: low });
  assert.ok(frame().includes(t.effortSources.run), frame());
  await press("ARROW_DOWN", "ARROW_DOWN", "RETURN");
  assert.match(frame(), /gateway\/team\/company\/review/);
  await press("END", "RETURN");
  const expected = { all: low, steps: { recheck: high } };
  assert.deepEqual(previews.at(-1), expected);
  assert.ok(frame().includes(t.clearEffort), frame());
  await press("ESCAPE", "m");
  assert.deepEqual(previews.at(-1), expected);
  await press("ESCAPE");
  assert.match(frame(), /f m draft/);
  assert.deepEqual(previews.at(-1), expected);
  assert.equal(launches.length, 0);
  await press("TAB", "RETURN");
  assert.deepEqual(structuredClone(launches), [
    { input: { topic: "f m draft" }, envNames: [], reasoningEffort: expected },
  ]);
});

test("Setup clears a single Step or all adjustments, preserving its text draft and isolation", async (context) => {
  const previews = [],
    launches = [];
  const { press } = await render(
    context,
    {
      resolveLoom: async ({ reasoningEffort }) => {
        previews.push(reasoningEffort);
        return withReview;
      },
      startRun: async (_, request) => {
        launches.push(request);
        return { runId };
      },
    },
    { initialLoom: withReview },
    60,
    18,
  );
  await press(
    "RETURN",
    "RETURN",
    ..."notes",
    "ESCAPE",
    "END",
    "RETURN",
    "RETURN",
    "END",
    "RETURN",
  );
  assert.deepEqual(previews.at(-1), { all: low });
  await press("ARROW_DOWN", "RETURN", "ARROW_DOWN", "RETURN");
  assert.deepEqual(previews.at(-1), {
    all: low,
    steps: { review: { mode: "author" } },
  });
  await press("RETURN", "HOME", "RETURN");
  assert.deepEqual(previews.at(-1), { all: low });
  await press("END", "RETURN");
  assert.equal(previews.at(-1), undefined);
  assert.match(await press("HOME"), /notes/);
  await press("TAB", "RETURN");
  assert.deepEqual(structuredClone(launches), [
    { input: { topic: "notes" }, envNames: [] },
  ]);
});

test("a single Agent can bypass an unsupported saved level with a service default", async (context) => {
  const single = {
    ...withReview,
    entryKind: "agent",
    effortPlan: [
      {
        modelPurpose: "default",
        setting: { source: "global", value: "high" },
        effective: { source: "settings", value: "high" },
        choices: [],
        issue: "unsupported_effort",
      },
    ],
  };
  const launches = [];
  const { press, frame } = await render(
    context,
    {
      resolveLoom: async ({ reasoningEffort }) =>
        !reasoningEffort
          ? single
          : {
              ...single,
              effortPlan: [
                {
                  modelPurpose: "default",
                  choice: { mode: "service_default", source: "run" },
                  effective: { source: "service_default" },
                  choices: [],
                },
              ],
            },
      startRun: async (_, request) => {
        launches.push(request);
        return { runId };
      },
    },
    { initialLoom: single },
  );
  await press("RETURN");
  assert.ok(frame().includes(t.effortIssues.unsupported_effort), frame());
  assert.ok(!frame().includes(t.attachFiles), frame());
  assert.ok(!frame().includes(t.attachDirs), frame());
  assert.ok(frame().includes(t.preflight.adjust), frame());
  await press("TAB", "RETURN");
  assert.equal(launches.length, 0);
  assert.ok(!frame().includes(t.allAgents), frame());
  await press("END", "RETURN");
  assert.ok(frame().includes(t.serviceDefault), frame());
  assert.ok(!frame().includes(t.effortIssues.unsupported_effort), frame());
  await press("TAB", "RETURN");
  assert.deepEqual(launches[0].reasoningEffort, {
    all: { mode: "service_default" },
  });
});

test("a stale account and unknown suggestions are visible and no fixed levels are fabricated", async (context) => {
  const target = {
    ...withReview,
    effortPlan: [
      { ...reviewPlan[0], catalogStatus: "stale" },
      {
        step: "recheck",
        modelPurpose: "reasoning",
        suggestion: { source: "step", value: "high" },
        warning: "unknown_suggestion",
        effective: { source: "service_default" },
      },
    ],
  };
  const { press, frame } = await render(
    context,
    { resolveLoom: async () => target },
    { initialLoom: target },
  );
  await press("RETURN", "f");
  assert.ok(frame().includes(t.catalogStatus.stale), frame());
  assert.ok(frame().includes(t.effortIssues.unknown_suggestion), frame());
  await press("RETURN");
  assert.ok(frame().includes(t.noCommonEffort), frame());
  assert.doesNotMatch(frame(), /\b(low|medium|high)\b/);
});

test("resume reads the pinned Run preview and only confirms replacement or clearing after y", async (context) => {
  const failed = {
    ...ended,
    entryKind: "workflow",
    status: { kind: "ended", reason: "failed" },
    workflow: { next: "recheck" },
    resumeReason: "failure",
  };
  const calls = [],
    previews = [];
  const { press, frame } = await render(
    context,
    {
      async *watch() {
        yield { state: failed, history };
      },
      previewResume: async (request) => {
        previews.push(request);
        return {
          effortPlan: reviewPlan,
          reasoningEffort:
            request.reasoningEffort === undefined
              ? { all: low }
              : (request.reasoningEffort ?? undefined),
        };
      },
      resume: async (...args) => {
        calls.push(args);
        return { runId };
      },
    },
    { initialRunId: runId },
  );
  await press("r", "f");
  assert.deepEqual(previews.at(-1), { runId });
  assert.match(frame(), /low/);
  await press("ARROW_DOWN", "ARROW_DOWN", "RETURN", "END", "RETURN");
  const next = { all: low, steps: { recheck: high } };
  assert.deepEqual(previews.at(-1), { runId, reasoningEffort: next });
  await press("ESCAPE");
  assert.equal(calls.length, 0);
  await press("y");
  assert.deepEqual(calls, [[runId, [], next]]);
  await press("r", "f", "END", "RETURN");
  assert.deepEqual(previews.at(-1), { runId, reasoningEffort: null });
  assert.ok(frame().includes(t.resetEffort), frame());
  await press("y");
  assert.deepEqual(calls.at(-1), [runId, [], null]);
});

test("first Run connects, authorizes, syncs and assigns two purposes before returning to the same draft", async (context) => {
  let connection;
  let saved = {};
  const actions = [];
  const launches = [];
  const previews = [];
  const target = {
    ...loaded,
    requiredPurposes: ["reasoning", "default"],
    missingPurposes: ["reasoning", "default"],
    effectiveModels: {},
    effortPlan: [
      {
        step: "review",
        modelPurpose: "reasoning",
        effective: { source: "service_default" },
      },
      {
        step: "draft",
        modelPurpose: "default",
        effective: { source: "service_default" },
      },
    ],
  };
  const effectiveSettings = async () =>
    Object.fromEntries(
      Object.entries(saved).map(([key, model]) => [
        key,
        { source: "loom", model },
      ]),
    );
  const { press, frame, renderer } = await render(
    context,
    {
      ...accountSettings,
      providerCatalog: async () => ({
        providers: {
          gateway: {
            name: "Example subscription",
            fields: {
              baseUrl: { type: "url", fixed: "https://example.org/v1" },
              authMethod: { type: "string", fixed: "chatgpt_oauth" },
              protocol: { type: "string", fixed: "responses" },
            },
            catalog: {
              source: "account",
              allowManualIds: false,
              modelsByProtocol: {},
            },
          },
        },
      }),
      resolveLoom: async (input) => {
        previews.push(input);
        return {
          ...target,
          missingPurposes: target.requiredPurposes.filter((key) => !saved[key]),
          effectiveModels: await effectiveSettings(),
        };
      },
      getSettings: async () => saved,
      effectiveSettings,
      saveProvider: async (input) => {
        actions.push(input);
        connection = { ...account, status: "required", config: {} };
        return connection;
      },
      authorizeProvider: async (...args) => {
        actions.push(args);
        connection = account;
      },
      listProviders: async (query) => {
        if (query?.refresh) {
          actions.push(query);
          connection = {
            ...account,
            catalogStatus: "synced",
            models: instance.models,
            candidates: instance.models,
          };
        }
        return connection ? [connection] : [];
      },
      setSettings: async (input) => {
        actions.push(input);
        saved = input.settings;
      },
      startRun: async (...args) => {
        launches.push(args);
        return { runId };
      },
    },
    { initialLoom: target },
    86,
    26,
  );
  context.mock.method(renderer, "suspend", async () => actions.push("suspend"));
  context.mock.method(renderer, "resume", async () => actions.push("resume"));
  await press("RETURN", "RETURN", ..."agenda m /", "ESCAPE", "TAB", "RETURN");
  assert.ok(frame().includes(t.selectTemplate), frame());
  await press("RETURN");
  assert.deepEqual(actions, []);
  await press("y");
  assert.match(frame(), /Reviewer/);
  assert.deepEqual(actions, [
    { type: "gateway", config: {}, create: true },
    "suspend",
    ["gateway", "team", "login"],
    "resume",
    { type: "gateway", instance: "team", refresh: true },
  ]);
  await press("/", ..."company/review", "RETURN", "RETURN");
  assert.ok(frame().includes(t.applyModels.title("Reviewer")), frame());
  assert.match(frame(), /review/);
  assert.doesNotMatch(frame(), new RegExp(t.purposes.coding));
  await press("s");
  assert.equal(actions.length, 6);
  assert.deepEqual(actions.at(-1), {
    scope: "loom",
    loom,
    settings: { default: model, reasoning: model },
  });
  assert.match(frame(), /agenda m \//);
  assert.ok(!frame().includes(t.missingPurposes), frame());
  assert.equal(launches.length, 0);
  assert.deepEqual(previews.at(-1), { directory: loom.directory });
  await press("TAB", "RETURN");
  assert.equal(launches.length, 1);
  assert.equal(launches[0][1].input.topic, "agenda m /");
});

test("the guide continues a partial assignment and only rechecks reads after a saved batch", async (context) => {
  const target = {
    ...loaded,
    requiredPurposes: ["default", "reasoning"],
    missingPurposes: ["default", "reasoning"],
  };
  let saved = {};
  const writes = [];
  let failRead = false;
  const effectiveSettings = async () =>
    Object.fromEntries(
      Object.entries(saved).map(([k, model]) => [k, { source: "loom", model }]),
    );
  const { press, frame } = await render(
    context,
    {
      ...settings,
      resolveLoom: async () => {
        if (failRead) {
          failRead = false;
          throw Error("preview unavailable");
        }
        return {
          ...target,
          missingPurposes: target.requiredPurposes.filter((k) => !saved[k]),
          effectiveModels: await effectiveSettings(),
        };
      },
      listProviders: async () => [
        {
          ...instance,
          status: "none",
          models: [...instance.models, { id: "other" }],
        },
      ],
      effectiveSettings,
      getSettings: async () => saved,
      setSettings: async (input) => {
        writes.push(input);
        saved = input.settings;
        failRead = writes.length === 1;
      },
    },
    { initialLoom: target },
    54,
    18,
  );
  await press("RETURN", "m", "RETURN", "ARROW_DOWN", "RETURN", "s");
  assert.match(frame(), /preview unavailable/);
  assert.deepEqual(saved, { default: model });
  await press("RETURN");
  assert.match(frame(), /Reviewer/);
  assert.equal(writes.length, 1);
  await press("ARROW_DOWN", "RETURN", "s");
  assert.ok(frame().includes(t.setup), frame());
  assert.deepEqual(saved, {
    default: model,
    reasoning: { ...model, model: "other" },
  });
  assert.equal(writes.length, 2);
});

test("a missing purpose follows the existing account without flattening inheritance", async (context) => {
  const target = {
    ...loaded,
    requiredPurposes: ["default", "reasoning"],
    missingPurposes: ["reasoning"],
  };
  const saved = {};
  const writes = [];
  const effectiveSettings = async () => ({
    default: { source: "global", model },
    ...(saved.reasoning && {
      reasoning: { source: "loom", model: saved.reasoning },
    }),
  });
  const { press, frame } = await render(
    context,
    {
      ...settings,
      effectiveSettings,
      getSettings: async () => saved,
      listProviders: async (query) => {
        assert.ok(!query?.refresh);
        return [
          { ...instance, instance: "different", status: "authorized" },
          { ...instance, status: "authorized" },
        ];
      },
      resolveLoom: async () => ({
        ...target,
        missingPurposes: saved.reasoning ? [] : ["reasoning"],
        effectiveModels: await effectiveSettings(),
      }),
      setSettings: async (input) => {
        writes.push(input);
        Object.assign(saved, input.settings);
      },
    },
    { initialLoom: target },
  );
  await press("RETURN", "m", "RETURN", "s");
  assert.ok(frame().includes(t.setup), frame());
  assert.deepEqual(writes, [
    { scope: "loom", loom, settings: { reasoning: model } },
  ]);
});

test("repairing one account restores both bindings without writing settings or starting a Run", async (context) => {
  const effectiveModels = {
    default: { source: "global", model },
    reasoning: { source: "global", model },
  };
  const target = {
    ...loaded,
    requiredPurposes: ["default", "reasoning"],
    effectiveModels,
  };
  const calls = [];
  let current = { ...account, status: "required" };
  const { press, frame, renderer } = await render(
    context,
    {
      ...accountSettings,
      resolveLoom: async () => target,
      listProviders: async (query) => {
        if (query?.refresh) {
          calls.push(query);
          current = {
            ...account,
            catalogStatus: "synced",
            models: instance.models,
            candidates: instance.models,
          };
        }
        return [current];
      },
      authorizeProvider: async (...args) => {
        calls.push(args);
        current = account;
      },
      setSettings: async () => calls.push("write"),
      startRun: async () => calls.push("start"),
    },
    { initialLoom: target },
  );
  context.mock.method(renderer, "suspend", async () => {});
  context.mock.method(renderer, "resume", async () => {});
  await press("RETURN");
  assert.ok(frame().includes(t.preflight.authorize), frame());
  await press("TAB", "RETURN", "y");
  assert.deepEqual(calls, [
    ["gateway", "team", "login"],
    { type: "gateway", instance: "team", refresh: true },
  ]);
  assert.ok(frame().includes(t.setup), frame());
  assert.ok(frame().includes(t.guide.restored), frame());
});

test("provider shortcut starts with the selected connection and adds an optional global purpose", async (context) => {
  const settingsWrites = [];
  const connections = [
    { ...instance, instance: "second", status: "none" },
    { ...instance, status: "none" },
  ];
  const { press, frame } = await render(context, {
    ...settings,
    listProviders: async () => connections,
    setSettings: async (input) => settingsWrites.push(input),
  });
  await press(" ", ..."settings", "RETURN", "TAB", "ARROW_DOWN", "g", "RETURN");
  assert.ok(frame().includes(t.applyModels.title("Reviewer")), frame());
  await press("ARROW_DOWN", "ARROW_DOWN", "RETURN", "s");
  assert.deepEqual(settingsWrites, [
    { scope: "global", settings: { default: model, coding: model } },
  ]);
  assert.ok(frame().includes(t.providers), frame());
});

test("the single-account picker keeps the connection in the heading and identifies the focused model", async (context) => {
  const { press, frame } = await render(context, {
    ...settings,
    listProviders: async () => [
      {
        ...account,
        catalogStatus: "synced",
        candidates: instance.models,
        models: [...instance.models, { id: "second/id", name: "Second" }],
      },
    ],
  });
  await press(" ", ..."settings", "RETURN", "g");
  assert.equal(frame().split("My gateway").length - 1, 1, frame());
  assert.match(frame(), /company\/review/);
  await press("ARROW_DOWN");
  assert.match(frame(), /second\/id/);
  await press("/", ..."no-such-model", "RETURN");
  assert.ok(frame().includes(t.noResults), frame());
  await press("ESCAPE");
  assert.match(frame(), /Reviewer/);
});

test("saved effort pins the entire inherited choice and identical overrides remain explicit until restored", async (context) => {
  let local = {};
  let global = { reasoning: model };
  const writes = [];
  const { press, frame } = await render(
    context,
    {
      ...settings,
      listProviders: async () => [{ ...instance, status: "authorized" }],
      resolveLoom: async () => ({ ...loaded, requiredPurposes: ["reasoning"] }),
      getSettings: async ({ scope }) => (scope === "global" ? global : local),
      effectiveSettings: async ({ scope }) => ({
        reasoning:
          scope !== "global" && local.reasoning
            ? { source: "loom", model: local.reasoning }
            : { source: "global", model: global.reasoning },
      }),
      setModel: async (input) => {
        writes.push(input);
        local = input.model ? { reasoning: input.model } : {};
      },
    },
    { initialLoom: { ...loaded, requiredPurposes: ["reasoning"] } },
    84,
    22,
  );
  await press("m", "RETURN", "RETURN");
  assert.deepEqual(writes, []);
  assert.ok(frame().includes(t.management.inherited), frame());
  await press("e", "END", "RETURN");
  assert.ok(frame().includes(t.management.pin), frame());
  await press("y");
  const fixed = { ...model, options: { reasoningEffort: "high" } };
  assert.deepEqual(writes, [
    { scope: "loom", loom, purpose: "reasoning", model: fixed },
  ]);
  global = { reasoning: fixed };
  await press("u", "TAB", "TAB");
  assert.ok(frame().includes(t.management.same), frame());
  await press("r");
  assert.match(frame(), /high/);
  global = { reasoning: model };
  await press("y");
  assert.equal(writes.length, 1);
  assert.ok(frame().includes(t.applyModels.changed), frame());
  await press("r", "y");
  assert.equal(writes.length, 2);
  assert.ok(frame().includes(t.management.inherited), frame());
});

test("a changed connection cannot silently redirect an approved model switch", async (context) => {
  let info = { ...instance, status: "authorized" };
  const writes = [];
  const { press, frame } = await render(context, {
    ...settings,
    listProviders: async () => [info],
    setModel: async (input) => writes.push(input),
  });
  await press(" ", ..."settings", "RETURN", "RETURN", "RETURN");
  assert.match(frame(), /example.org/);
  info = {
    ...info,
    config: { ...info.config, baseUrl: "https://new.example/v1" },
  };
  await press("y");
  assert.deepEqual(writes, []);
  assert.ok(frame().includes(t.management.different), frame());
});

test("project settings from the palette start global and can edit a shadowed global batch without changing the project", async (context) => {
  const projectDir = "/tmp/Atlas";
  let held = { ...model, instance: "work" };
  const writes = [];
  let global = {};
  const { press, frame } = await render(
    context,
    {
      ...settings,
      getSettings: async ({ scope }) =>
        scope === "global" ? global : { default: held },
      effectiveSettings: async ({ scope }) =>
        scope === "global"
          ? global.default
            ? { default: { source: "global", model } }
            : {}
          : { default: { source: "project", model: held } },
      listProviders: async () => [{ ...instance, status: "authorized" }],
      setSettings: async (input) => {
        writes.push(input);
        global = input.settings;
      },
    },
    { initialProjectDir: projectDir },
    94,
    26,
  );
  await press("ARROW_DOWN", " ", ..."settings", "RETURN");
  assert.ok(frame().includes(t.management.global), frame());
  await press("g", "RETURN", "s");
  assert.ok(frame().includes(t.management.kept), frame());
  held = { ...model, instance: "work-updated" };
  await press("y");
  assert.deepEqual(writes, []);
  assert.ok(frame().includes(t.applyModels.changed), frame());
  await press("RETURN", "s");
  assert.match(frame(), /work-updated/);
  assert.deepEqual(writes, []);
  await press("y");
  assert.deepEqual(writes, [{ scope: "global", settings: { default: model } }]);
  await press("v", "ARROW_DOWN", "RETURN");
  assert.match(frame(), /Atlas/);
  assert.ok(frame().includes(t.management.override), frame());
  assert.match(frame(), /work/);
});

test("host bindings stay read-only and clearing an override with no fallback previews the missing purpose", async (context) => {
  let host = true;
  const { press, frame } = await render(
    context,
    {
      ...settings,
      resolveLoom: async () => ({ ...loaded, requiredPurposes: ["default"] }),
      getSettings: async ({ scope }) =>
        scope === "global" ? {} : { default: model },
      effectiveSettings: async ({ scope }) =>
        scope === "global"
          ? {}
          : { default: { source: host ? "host" : "loom", model } },
      setModel: async () => assert.fail("unexpected write"),
    },
    { initialLoom: { ...loaded, requiredPurposes: ["default"] } },
    56,
    19,
  );
  await press("m", "r", "e", "RETURN", ".");
  assert.ok(frame().includes(t.management.locked), frame());
  host = false;
  await press("ESCAPE", "u", "r");
  assert.ok(frame().includes(t.management.missing.slice(0, 15)), frame());
  await press("RETURN");
  assert.ok(frame().includes(t.management.override), frame());
});
