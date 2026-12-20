import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { resolve } from "node:path";
import { test } from "node:test";
import type { LoomInputDescription } from "@intloom/kernel";
import { CommandInputError, UsageError } from "../../src/command/errors.ts";
import {
  collectFields,
  completeFields,
  describeInputs,
} from "../../src/command/fields.ts";
import { InputError, readJsonInput } from "../../src/input.ts";
import { fieldGroups } from "../../src/operations/fields.ts";
import { choiceAnswer } from "../../src/operations/questions.ts";
import { environment } from "../../src/operations/submit.ts";

const form: LoomInputDescription = {
  kind: "custom",
  schema: {
    oneOf: [
      {
        type: "object",
        required: ["name", "count"],
        properties: {
          name: { type: "string", enum: ["001", "002"] },
          count: { type: "integer" },
          cost: { type: "number" },
          paid: { type: "boolean" },
        },
      },
      {
        type: "object",
        required: ["files"],
        properties: {
          files: { type: "array", prefixItems: [{ type: "string" }] },
        },
      },
    ],
  },
};

test("the command and workspace project the same input branches and typed scalars", async () => {
  const groups = fieldGroups(form);
  assert.deepEqual(groups[0]?.[0]?.choices, ["001", "002"]);
  assert.equal(groups[1]?.[0]?.kind, "file");
  assert.deepEqual(
    fieldGroups({ kind: "custom", schema: { type: "string" } }),
    [],
  );
  const complete = (...field: string[]) =>
    completeFields(
      form,
      collectFields({ field }),
      false,
      new AbortController().signal,
    );
  assert.deepEqual(
    { ...(await complete("name=001", "count=0", "cost=4e-1", "paid=false")) },
    { name: "001", count: 0, cost: 0.4, paid: false },
  );
  for (const pair of [
    "count=1.5",
    "count=9007199254740992",
    "cost=NaN",
    "paid=0",
    "files=x",
    "unknown=y",
  ])
    await assert.rejects(complete(pair), CommandInputError);
  assert.throws(
    () => collectFields({ prompt: "one", field: ["prompt=two"] }),
    UsageError,
  );
  assert.throws(() => collectFields({ field: ["invalid"] }), UsageError);
});

test("explicit string choices resolve a branch before scalar conversion", async () => {
  const input: LoomInputDescription = {
    kind: "custom",
    schema: {
      oneOf: [
        {
          type: "object",
          properties: {
            mode: { type: "string", const: "count" },
            value: { type: "integer" },
          },
        },
        {
          type: "object",
          properties: {
            mode: { type: "string", enum: ["name", "code"] },
            value: { type: "string" },
          },
        },
      ],
    },
  };
  const complete = (...field: string[]) =>
    completeFields(
      input,
      collectFields({ field }),
      false,
      AbortSignal.timeout(5000),
    );
  assert.equal((await complete("value=17", "mode=count")).value, 17);
  assert.equal((await complete("mode=code", "value=017")).value, "017");
  await assert.rejects(complete("value=17"), CommandInputError);
  await assert.rejects(complete("mode=other", "value=17"), CommandInputError);
});

test("Agent guidance hides unsupported default paths and preserves custom fields", () => {
  const paths = { type: "array", items: { type: "string" } };
  const schema = {
    type: "object",
    properties: { prompt: { type: "string" }, files: paths, folders: paths },
  };
  const input = { kind: "default", schema } as const;
  const agent = describeInputs({ input, entryKind: "agent" });
  assert.match(agent, /--prompt/);
  assert.doesNotMatch(agent, /--file|--folder/);
  assert.match(describeInputs({ input, entryKind: "code" }), /--file/);
  assert.match(
    describeInputs({ input: { kind: "custom", schema }, entryKind: "agent" }),
    /--folder/,
  );
});

test("display labels preserve keys, enum values and path cardinality", async () => {
  const input: LoomInputDescription = {
    kind: "custom",
    schema: {
      type: "object",
      properties: {
        source: { type: "string" },
        style: { type: "string", enum: ["short", "full"] },
        files: {
          type: "array",
          minItems: 1,
          maxItems: 1,
          prefixItems: [{ type: "string" }],
        },
      },
    },
    display: {
      label: "Minutes",
      fields: {
        source: { control: "file", label: "Transcript" },
        style: { enumLabels: { short: "Brief" } },
      },
    },
  };
  const usage = describeInputs({ input, entryKind: "workflow" });
  assert.match(usage, /Transcript \(source\).*source=PATH/);
  assert.match(usage, /short \(Brief\).*full/);
  const complete = (file: string[]) =>
    completeFields(
      input,
      collectFields({ field: ["source=notes.txt", "style=short"], file }),
      false,
      AbortSignal.timeout(5000),
    );
  assert.deepEqual(
    { ...(await complete(["/one"])) },
    { source: resolve("notes.txt"), style: "short", files: ["/one"] },
  );
  await assert.rejects(complete(["/one", "/two"]), CommandInputError);
});

test("literal choices keep their schema order and partial labels", async () => {
  const brief = { type: "string", const: "brief" };
  const full = { type: "string", const: "full" };
  const input: LoomInputDescription = {
    kind: "custom",
    schema: {
      type: "object",
      properties: {
        style: { anyOf: [brief, full] },
        format: { type: "string", const: "md" },
        other: { oneOf: [brief, { type: "number" }] },
      },
    },
    display: {
      fields: {
        style: { enumLabels: { full: "All notes" } },
        format: { enumLabels: { md: "Markdown" } },
      },
    },
  };
  const [fields] = fieldGroups(input);
  assert.deepEqual(fields?.[0]?.choices, ["brief", "full"]);
  assert.equal(fields?.[2]?.kind, "json");
  const usage = describeInputs({ input, entryKind: "code" });
  assert.match(usage, /brief.*full \(All notes\)/);
  assert.match(usage, /md \(Markdown\)/);
  const values = await completeFields(
    input,
    collectFields({ field: ["style=full", "format=md"] }),
    false,
    AbortSignal.timeout(5000),
  );
  assert.deepEqual({ ...values }, { style: "full", format: "md" });
});

test("choice values never become UI actions, custom answers honor the question", () => {
  const q = {
    mode: "single",
    question: "Which?",
    options: [{ label: "Later", value: "deferred" }],
  } as const;
  assert.deepEqual(choiceAnswer(q, ["deferred"], []), {
    status: "answered",
    value: { kind: "option", value: "deferred" },
  });
  assert.throws(() => choiceAnswer(q, [], ["custom"]), InputError);
  assert.throws(() => choiceAnswer(q, ["a", "b"], []), InputError);
  assert.deepEqual(
    choiceAnswer(
      { ...q, mode: "multiple", allowCustom: true },
      ["deferred"],
      ["custom"],
    ),
    {
      status: "answered",
      value: [
        { kind: "option", value: "deferred" },
        { kind: "custom", text: "custom" },
      ],
    },
  );
});

test("env forwards only named values, with no value in validation errors", () => {
  const env = { KEY: "value", OTHER: "private" };
  assert.deepEqual(environment([], env), {});
  assert.deepEqual({ ...environment(["KEY"], env).env }, { KEY: "value" });
  assert.throws(() => environment(["KEY=private"], env), {
    reason: "envName",
    message: "envName",
  });
  assert.throws(() => environment(["MISSING"], env), {
    reason: "missingEnv",
    field: "MISSING",
  });
});

test("piped whole input decodes strict UTF-8 and releases the stream on interruption", async () => {
  const controller = new AbortController();
  const read = (stream: Readable) =>
    readJsonInput(undefined, "-", stream, controller.signal);
  assert.deepEqual(await read(Readable.from(['{"name":"张三"}'])), {
    name: "张三",
  });
  await assert.rejects(read(Readable.from([Buffer.of(0xff)])), {
    reason: "invalidEncoding",
  });
  await assert.rejects(read(Readable.from(["{"])), { reason: "invalidJson" });
  await assert.rejects(read(Readable.from(['{"amount":1e400}'])), {
    reason: "invalidJson",
  });
  const stream = new Readable({ read() {} });
  const pending = read(stream);
  const reason = new Error("stop");
  controller.abort(reason);
  await assert.rejects(pending, reason);
  assert.equal(stream.listenerCount("data"), 0);
  assert.equal(stream.isPaused(), true);
});
