import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import {
  canStart,
  createDraft,
  DraftInputError,
  requestFor,
  envNames,
} from "../../dist/interactive/setup/inputs.js";
import { pickLocalPaths } from "../../dist/interactive/setup/path-picker.js";
import {
  matchingQuestions,
  inScope,
  scopes,
  plain,
} from "../../dist/interactive/session/model.js";
import { submitAnswer } from "../../dist/interactive/detail/question.js";
import { t } from "../../dist/interactive/ui/messages.js";
import { interactive as en } from "../../dist/i18n/en/interactive.js";
import { interactive as zh } from "../../dist/i18n/zh-CN/interactive.js";

const loaded = {
  loom: {
    name: "@example/notes",
    version: "1.0.0",
    source: "local-build",
    directory: "/tmp/notes",
  },
  workDir: { source: "run" },
  missingPurposes: [],
  input: { kind: "custom" },
};
const object = (properties, required = []) => ({
  type: "object",
  properties,
  required,
});
const withSchema = (schema) => ({
  ...loaded,
  input: { kind: "custom", schema },
});

test("custom path controls preserve scalar and array shape without granting resources", () => {
  const form = withSchema(
    object({
      source: { type: "string" },
      directories: {
        type: "array",
        items: { type: "string" },
        minItems: 2,
        maxItems: 3,
      },
      files: {
        type: "array",
        minItems: 1,
        maxItems: 1,
        prefixItems: [{ type: "string" }],
      },
    }),
  );
  form.input.display = {
    fields: { source: { control: "file" }, directories: { control: "folder" } },
  };
  const draft = createDraft(form);
  draft.values.set("0.source", "notes.txt");
  draft.values.set("0.directories", "a\nb");
  draft.values.set("0.files", "a.txt");
  const request = requestFor(draft);
  assert.deepEqual(
    { ...request.input },
    {
      source: resolve("notes.txt"),
      directories: [resolve("a"), resolve("b")],
      files: [resolve("a.txt")],
    },
  );
  assert.equal(request.inputResources, undefined);
  for (const [key, value] of [
    ["source", "a\nb"],
    ["files", "a\nb"],
    ["directories", "a"],
    ["directories", "a\nb\nc\nd"],
  ]) {
    const values = new Map(draft.values).set(`0.${key}`, value);
    assert.throws(() => requestFor({ ...draft, values }), new RegExp(key));
  }
});

test("only a single explicit empty object is eligible for direct launch", () => {
  assert.ok(canStart(withSchema(object({}))));
  assert.ok(!canStart(loaded));
  assert.ok(!canStart(withSchema(object({ prompt: { type: "string" } }))));
  assert.ok(
    !canStart({ ...withSchema(object({})), missingPurposes: ["default"] }),
  );
  assert.ok(
    !canStart({ ...withSchema(object({})), workDir: { source: "required" } }),
  );
});
function jsonError(control) {
  return (error) =>
    error instanceof DraftInputError &&
    error.control === control &&
    error.cause instanceof SyntaxError;
}
test("missing schema, arrays and primitive JSON are retained exactly", () => {
  for (const value of [
    null,
    false,
    0,
    "",
    [],
    [null, 0, false],
    { data: { nested: true } },
  ]) {
    const draft = createDraft(loaded);
    draft.values.set("json", JSON.stringify(value));
    assert.deepEqual(requestFor(draft).input, value);
  }
  assert.throws(() => requestFor(createDraft(loaded)), jsonError("json"));
});
test("JSON numbers that would turn into null are rejected before submission", () => {
  const whole = createDraft(loaded);
  whole.values.set("json", '{"amount":1e400}');
  assert.throws(() => requestFor(whole), jsonError("json"));
  const draft = createDraft(withSchema(object({ data: { type: "array" } })));
  draft.values.set("0.data", "[-1e400]");
  assert.throws(() => requestFor(draft), jsonError("0.data"));
});
test("only active fields are sent and business files do not become attached resources", () => {
  const draft = createDraft(
    withSchema({
      oneOf: [
        object(
          {
            limit: { type: "integer" },
            enabled: { type: "boolean" },
            files: { type: "array", items: { type: "string" } },
          },
          ["limit"],
        ),
        object({ title: { type: "string" } }),
      ],
    }),
  );
  assert.throws(() => requestFor(draft), /limit/);
  draft.values = new Map([
    ["0.limit", "0"],
    ["0.enabled", "false"],
    ["0.files", "report A.txt"],
    ["1.title", "Another"],
    ["files", "attached B.txt"],
    ["folders", "assets"],
    ["workDir", "working dir"],
    ["env", "TOKEN_A, TOKEN_B TOKEN_A"],
  ]);
  const req = requestFor(draft);
  assert.deepEqual(
    { ...req.input },
    { limit: 0, enabled: false, files: [resolve("report A.txt")] },
  );
  assert.deepEqual(req.inputResources, {
    files: [resolve("attached B.txt")],
    folders: [resolve("assets")],
  });
  assert.equal(req.workDir, resolve("working dir"));
  assert.deepEqual(req.envNames, ["TOKEN_A", "TOKEN_B"]);
  assert.deepEqual(envNames(" "), []);
  draft.branch = 1;
  assert.deepEqual({ ...requestFor(draft).input }, { title: "Another" });
  draft.branch = 2;
  draft.values.set("json", "false");
  assert.equal(requestFor(draft).input, false);
});
test("new Runs prefill only explicit working directories, input and attachments", () => {
  const source = {
    runId: "old",
    workDir: "/tmp/run",
    workDirSource: "run",
    input: 0,
    inputResources: { files: ["/tmp/record"] },
  };
  const first = createDraft(loaded, source);
  assert.notEqual(first.id, createDraft(loaded).id);
  assert.notEqual(
    first.id,
    createDraft(loaded, { ...source, runId: "other" }).id,
  );
  assert.deepEqual(requestFor(first), {
    input: 0,
    inputResources: source.inputResources,
    envNames: [],
  });
  const agent = createDraft({ ...loaded, entryKind: "agent" }, source);
  assert.deepEqual(requestFor(agent), { input: 0, envNames: [] });
  const explicit = { ...source, workDirSource: "request" };
  assert.equal(
    requestFor(createDraft(loaded, explicit)).workDir,
    source.workDir,
  );
  assert.equal(
    requestFor(
      createDraft(
        { ...loaded, workDir: { source: "project", path: "/project" } },
        explicit,
      ),
    ).workDir,
    undefined,
  );
});
test("a history draft opens the matching form only for a lossless, unambiguous input", () => {
  const target = withSchema({
    anyOf: [
      object({ prompt: { type: "string" } }, ["prompt"]),
      object(
        {
          files: { type: "array", items: { type: "string" } },
          limit: { type: "integer" },
          enabled: { type: "boolean" },
        },
        ["files"],
      ),
    ],
  });
  const draft = (input, form = target) =>
    createDraft(form, { runId: "old", input, workDirSource: "run" });
  const input = { enabled: false, limit: 0, files: ["/tmp/notes 1.txt"] };
  const editable = draft(input);
  assert.equal(editable.branch, 1);
  assert.equal(editable.values.get("1.files"), input.files[0]);
  editable.values.set("1.limit", "5");
  assert.deepEqual({ ...requestFor(editable).input }, { ...input, limit: 5 });
  editable.branch = 2;
  assert.deepEqual(requestFor(editable).input, input);
  assert.equal(draft({ prompt: "会议记录" }).branch, 0);
  for (const value of [
    { prompt: "", extra: 1 },
    { prompt: "" },
    { prompt: null },
    { files: ["relative"] },
    { files: [] },
    { files: ["/a\n/b"] },
    { files: ["/a"], enabled: "false" },
    { prompt: "a", files: ["/b"] },
  ]) {
    const fallback = draft(value);
    assert.equal(fallback.branch, 2);
    assert.deepEqual(requestFor(fallback).input, value);
  }
  const a = object({ name: { type: "string" } });
  assert.equal(draft({ name: "Lin" }, withSchema({ anyOf: [a, a] })).branch, 2);
});

test("macOS picker handles cancellation, malformed paths and manual fallback", async () => {
  const request = { kind: "file", multiple: false, title: "Files" };
  const fixture = (stdout) => ({
    platform: "darwin",
    interactive: true,
    env: {},
    execute: async () => ({ stdout }),
  });
  const result = await pickLocalPaths(
    request,
    fixture('{"status":"selected","paths":["/tmp/report 1"]}'),
  );
  assert.deepEqual(result, { status: "selected", paths: ["/tmp/report 1"] });
  assert.equal(
    (await pickLocalPaths(request, fixture('{"status":"cancelled"}'))).status,
    "cancelled",
  );
  for (const bad of [
    "bad JSON",
    '{"status":"selected","paths":["relative"]}',
    '{"status":"selected","paths":["/tmp/a","/tmp/b"]}',
  ]) {
    assert.equal(
      (await pickLocalPaths(request, fixture(bad))).status,
      "failed",
    );
  }
  for (const deps of [
    { platform: "linux" },
    { interactive: false },
    { env: { SSH_CONNECTION: "remote" } },
    { env: { CI: "1" } },
  ]) {
    assert.equal(
      (await pickLocalPaths(request, { ...fixture(""), ...deps })).status,
      "unavailable",
    );
  }
});
test("counts distinguish actionable Runs, questions, interrupted Runs and receipt hits", () => {
  const open = { kind: "open" };
  const row = {
    status: open,
    state: {
      status: open,
      phase: "running",
      questions: [
        { questionId: "q1", status: "pending" },
        { questionId: "q2", status: "deferred" },
      ],
    },
  };
  const failed = { status: { kind: "ended", reason: "failed" } };
  const interrupted = {
    status: open,
    state: { ...row.state, interruption: { reason: "offline" } },
  };
  const paused = {
    status: open,
    phase: "paused",
    state: { ...row.state, phase: "paused" },
  };
  const rows = [row, failed, interrupted, paused];
  assert.deepEqual(
    scopes.map((scope) => rows.filter((item) => inScope(item, scope)).length),
    [4, 1, 1, 1, 1, 1],
  );
  assert.equal(matchingQuestions(row).length, 2);
  assert.equal(matchingQuestions(paused).length, 0);
  const receipt = {
    ...row,
    hits: [{ source: "receipt", questionId: "q0", historyId: 5 }],
  };
  assert.equal(matchingQuestions(receipt).length, 0);
  assert.equal(inScope(receipt, "active"), false);
  const hit = { ...row, hits: [{ source: "question", questionId: "q2" }] };
  assert.deepEqual(matchingQuestions(hit), [row.state.questions[1]]);
  assert.equal(plain("\x1b[31mred\x1b[0m\ntext"), "red text");
});
test("stale answers stop at a fresh question read and deferral remains actionable", async () => {
  const item = { questionId: "q1", status: "pending" };
  const answer = { status: "deferred" };
  const api = {
    question: async () => ({
      status: "found",
      question: { ...item, status: "answered" },
    }),
    answer: async () => assert.fail("question is closed"),
  };
  assert.equal(await submitAnswer(api, item, answer), t.closed);
  const pending = {
    question: async () => ({ status: "found", question: item }),
    answer: async () => ({
      status: "pending",
      question: { ...item, status: "deferred", issues: [] },
    }),
  };
  assert.equal(await submitAnswer(pending, item, answer), t.deferred);
});
test("both dictionaries contain all UI messages", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  assert.notEqual(en.settings, zh.settings);
  assert.equal(
    Object.values(en).some((text) => /\p{Script=Han}/u.test(text)),
    false,
  );
});
