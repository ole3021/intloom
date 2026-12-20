import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { executeLoom } from "../scripts/execute.mjs";

const sdkUrl = import.meta.resolve("@intloom/loom-sdk");
const zodUrl = import.meta.resolve("zod");
async function fixture(t, source, kind = "code", extra = {}) {
  const root = await mkdtemp(join(tmpdir(), "external-loom-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "package");
  const workDir = join(root, "output");
  await mkdir(directory);
  await mkdir(workDir);
  await writeFile(
    join(directory, "entry.mjs"),
    `import { code, agent, workflow } from ${JSON.stringify(sdkUrl)};\nimport { z } from ${JSON.stringify(zodUrl)};\n${source}`,
  );
  await writeFile(
    join(directory, "loom.json"),
    JSON.stringify({
      schemaVersion: "0.6",
      name: "Executor conformance fixture",
      package: { name: "@experiment/conformance", version: "1.0.0" },
      entry: { module: "entry.mjs", export: "default", kind },
      ...extra,
    }),
  );
  return { directory, workDir, input: { prompt: "test" } };
}
const publicSchema = {
  inputSchema: { module: "entry.mjs", export: "inputSchema" },
};

test("public input transforms once and Code entry uses public schema", async (t) => {
  const options = await fixture(
    t,
    `
    export const inputSchema = z.number().transform(value => value + 1);
    export const adapt = value => value * 2;
    export default code({ inputSchema: z.string(), fn: value => value,
      outputSchema: z.number().transform(value => value + 3) });
  `,
    "code",
    {
      ...publicSchema,
      fromEntryInput: { module: "entry.mjs", export: "adapt" },
    },
  );
  const result = await executeLoom({ ...options, input: 2 });
  assert.equal(result.status, "succeeded", JSON.stringify(result));
  assert.equal(result.value, 9);
});

test("flat Workflow routes forward, retains actual previous step and applies Step overrides", async (t) => {
  const options = await fixture(
    t,
    `
    export default workflow(z.number())
      .step('first', { exec: code({ fn: value => value + 1 }),
        output: { transform: value => ({ data: value, next: 'finish' }) },
        next: { finish: 'last' } })
      .step('skipped', { exec: code({ fn() { throw new Error('Must skip'); } }) })
      .step('last', { exec: code({ inputSchema: z.string(), outputSchema: z.string(), fn: value => value }),
        input: { transform: (previous, view) => {
          if (view.previous.name !== 'first' || view.steps.skipped) throw new Error('Wrong view');
          return previous.data;
        }, schema: z.number().transform(value => value * 2) },
        output: { schema: z.number().transform(value => value + 10) } })
      .build();
  `,
    "workflow",
    {
      inputSchema: {
        module: "entry.mjs",
        export: "default",
        property: "inputSchema",
      },
    },
  );
  const result = await executeLoom({ ...options, input: 4 });
  assert.equal(result.status, "succeeded", JSON.stringify(result));
  assert.equal(result.value, 20);
  assert.deepEqual(
    result.events
      .filter((event) => event.type === "step_committed")
      .map((event) => event.name),
    ["first", "last"],
  );
});

test("Agent reads packaged Skill, invokes validated tool and validates original result schema", async (t) => {
  const options = await fixture(
    t,
    `
    const double = code({ name: 'double', description: 'Double a number',
      inputSchema: z.object({ value: z.number() }),
      fn: ({value}) => value * 2, outputSchema: z.number() });
    export default agent({ instructions: 'Use evidence.', skills: ['skills/test'],
      tools: [double], resultSchema: z.object({ value: z.number() }).transform(value => ({ value: value.value + 1 })) });
  `,
    "agent",
  );
  await mkdir(join(options.directory, "skills/test"), { recursive: true });
  await writeFile(
    join(options.directory, "skills/test/SKILL.md"),
    "---\nname: test\ndescription: Test\n---\nUse the declared double tool.\n",
  );
  const result = await executeLoom({
    ...options,
    invokeAgent: async (request) => {
      assert.match(request.instructions, /Use the declared double tool/);
      assert.equal(request.resultSchema.properties.value.type, "number");
      return JSON.stringify({
        value: await request.tools[0].execute({ value: 3 }),
      });
    },
  });
  assert.equal(result.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, { value: 7 });
  assert.equal(result.counts.toolCalls, 1);
});

test("invalid Agent result fails even when the model claims success", async (t) => {
  const options = await fixture(
    t,
    `export default agent({ instructions: 'Return a count.', resultSchema: z.object({ count: z.number() }) });`,
    "agent",
  );
  const result = await executeLoom({
    ...options,
    invokeAgent: async () => '{"success":true,"count":"wrong"}',
  });
  assert.equal(result.status, "failed");
  assert.equal(result.error.stage, "agent.output");
});

test("tool failure cannot be swallowed by the model adapter", async (t) => {
  const options = await fixture(
    t,
    `
    const fail = code({ name: 'fail', description: 'Always fail', fn() { throw new Error('Tool failed'); } });
    export default agent({ instructions: 'Run tool.', tools: [fail] });
  `,
    "agent",
  );
  const result = await executeLoom({
    ...options,
    invokeAgent: async ({ tools }) => {
      await tools[0].execute({}).catch(() => {});
      return "Success";
    },
  });
  assert.equal(result.status, "failed");
  assert.match(result.error.message, /Tool failed/);
});

test("incomplete public input stops before any Agent invocation", async (t) => {
  const options = await fixture(
    t,
    `export const inputSchema = z.object({ task: z.string().min(1) }); export default agent({ instructions: 'Work.' });`,
    "agent",
    publicSchema,
  );
  const result = await executeLoom({
    ...options,
    input: {},
    invokeAgent() {
      throw new Error("Should not invoke");
    },
  });
  assert.equal(result.status, "failed");
  assert.equal(result.counts.agentCalls, 0);
});

test("Agent invocation budget prevents a model request", async (t) => {
  const options = await fixture(
    t,
    `export default agent({ instructions: 'Work.' });`,
    "agent",
  );
  const result = await executeLoom({
    ...options,
    maxAgentCalls: 0,
    invokeAgent() {
      throw new Error("Should not invoke");
    },
  });
  assert.equal(result.status, "failed");
  assert.match(result.error.message, /budget exceeded/);
});

test("business refusal and missing declared file remain distinct from technical status", async (t) => {
  const options = await fixture(
    t,
    `export default workflow()
    .step('reject', { exec: code({ fn: () => false }), output: { transform: () => ({ error: { accepted: false }, next: '_completed_' }) } })
    .build();`,
    "workflow",
    { output: { report: { type: "file", path: "missing.txt" } } },
  );
  const result = await executeLoom(options);
  assert.equal(result.status, "succeeded");
  assert.deepEqual(result.value, { accepted: false });
  assert.equal(result.outputs[0].exists, false);
});

test("Code saves and executes a generated module with real process receipts", async (t) => {
  const options = await fixture(
    t,
    `export default code({ async fn(_, context) {
    await context.fs.save({ path: 'result.mjs', content: 'console.log(6 * 7)' });
    await context.storage.set('written', true);
    if (!await context.storage.get('written')) throw new Error('Store did not retain value');
    const receipt = await context.process.run({ command: 'node', args: ['result.mjs'], cwd: context.workDir });
    if (receipt.status !== 'exited' || receipt.exitCode !== 0) throw new Error('Process failed');
    return { answer: receipt.stdout.trim(), exitCode: receipt.exitCode };
  } });`,
  );
  const result = await executeLoom(options);
  assert.equal(result.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, { answer: "42", exitCode: 0 });
  assert.equal(result.files[0].path, "result.mjs");
  assert.equal(
    await readFile(join(options.workDir, "result.mjs"), "utf8"),
    "console.log(6 * 7)",
  );
});

test("process timeout returns a timed-out receipt", async (t) => {
  const options = await fixture(
    t,
    `export default code({ async fn(_, context) {
    const receipt = await context.process.run({ command: 'node', args: ['-e', 'setTimeout(()=>{},10000)'], cwd: context.workDir, timeoutMs: 20 });
    return receipt.status;
  } });`,
  );
  const result = await executeLoom(options);
  assert.equal(result.status, "succeeded", JSON.stringify(result));
  assert.equal(result.value, "timed-out");
});

test("process commands receive only baseline environment and explicit additions", async (t) => {
  const options = await fixture(
    t,
    `export default code({ async fn(_, context) {
    const receipt = await context.process.run({ command: 'node',
      args: ['-e', 'console.log(JSON.stringify([process.env.LOOM_EXECUTOR_SECRET_PROBE ?? "absent", process.env.VISIBLE_PROBE]))'],
      cwd: context.workDir, env: { VISIBLE_PROBE: 'forwarded' } });
    return JSON.parse(receipt.stdout);
  } });`,
  );
  const previous = process.env.LOOM_EXECUTOR_SECRET_PROBE;
  process.env.LOOM_EXECUTOR_SECRET_PROBE = "synthetic-only";
  try {
    const result = await executeLoom(options);
    assert.equal(result.status, "succeeded", JSON.stringify(result));
    assert.deepEqual(result.value, ["absent", "forwarded"]);
  } finally {
    if (previous === undefined) delete process.env.LOOM_EXECUTOR_SECRET_PROBE;
    else process.env.LOOM_EXECUTOR_SECRET_PROBE = previous;
  }
});

test("unsupported user interaction fails explicitly and pre-aborted execution stays cancelled", async (t) => {
  const options = await fixture(
    t,
    `export default code({ async fn(_, context) { return context.user.ask({ message: 'Need input' }); } });`,
  );
  const failed = await executeLoom(options);
  assert.equal(failed.status, "failed");
  assert.match(failed.error.message, /Unsupported.*user.ask/);
  const cancelled = await executeLoom({
    ...options,
    signal: AbortSignal.abort(),
  });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.counts.codeCalls, 0);
});
