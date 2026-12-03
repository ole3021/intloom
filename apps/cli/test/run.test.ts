import assert from "node:assert/strict";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { startServer } from "@intloom/kernel";
import { runLoom, type RunHost, type RunOptions } from "../src/run.ts";

async function fixture(
  t: TestContext,
  source: string,
  kind = "code",
  output = {},
) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-cli-run-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "loom");
  const dataDir = join(root, "data");
  const workDir = join(root, "work");
  await mkdir(directory);
  await mkdir(workDir);
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({
      name: "@fixture/cli",
      version: "1.0.0",
      type: "module",
      loom: "./loom.json",
    }),
  );
  await writeFile(
    join(directory, "loom.json"),
    JSON.stringify({
      schemaVersion: "0.6",
      package: { name: "@fixture/cli", version: "1.0.0" },
      name: "CLI fixture",
      entry: { module: "main.js", export: "default", kind },
      resources: [],
      skills: [],
      output,
    }),
  );
  await writeFile(join(directory, "main.js"), source);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const controller = new AbortController();
  const run = (
    options: Partial<RunOptions> = {},
    host: Partial<RunHost> = {},
  ) =>
    runLoom(
      { directory, dataDir, workDir, json: true, ...options },
      {
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text),
        signal: controller.signal,
        terminal: false,
        ...host,
      },
    );
  const result = () => {
    assert.equal(stdout.length, 1, stdout.join("\n"));
    return JSON.parse(stdout[0] as string).result;
  };
  return {
    root,
    directory,
    dataDir,
    workDir,
    stdout,
    stderr,
    controller,
    run,
    result,
  };
}

function scriptedModels(t: TestContext) {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  const requests: string[] = [];
  process.env.OPENAI_API_KEY = "offline-cli-model-fixture";
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    assert.equal(request.url, "https://api.openai.com/v1/responses");
    const body = await request.json();
    assert.ok(
      body !== null &&
        typeof body === "object" &&
        "model" in body &&
        typeof body.model === "string",
    );
    requests.push(body.model);
    return Response.json({
      id: `resp_${requests.length}`,
      model: body.model,
      status: "completed",
      output: [
        {
          type: "message",
          role: "assistant",
          id: `msg_${requests.length}`,
          content: [
            {
              type: "output_text",
              text: `Selected ${body.model}`,
              annotations: [],
            },
          ],
        },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  });
  return requests;
}

test("run selects all four model purposes within a Workflow without changing thinking levels", async (t) => {
  const requests = scriptedModels(t);
  const f = await fixture(
    t,
    `export default {kind:"workflow",steps:[
      {name:"ordinary",exec:{kind:"agent",instructions:"Reply briefly."}},
      ...["low","medium","high"].map(thinking=>({
        name:thinking,exec:{kind:"agent",instructions:"Reply briefly.",thinking},
        input:{transform:()=>({prompt:"Continue."})}
      }))
    ]};`,
    "workflow",
  );
  assert.equal(
    await f.run({
      input: '{"prompt":"Begin."}',
      model: "openai/gpt-4o-mini",
      thinkingLowModel: "openai/gpt-4.1-mini",
      thinkingMediumModel: "openai/gpt-4.1",
      thinkingHighModel: "openai/gpt-4o",
    }),
    0,
    f.stdout.join("\n"),
  );
  assert.deepEqual(requests, [
    "gpt-4o-mini",
    "gpt-4.1-mini",
    "gpt-4.1",
    "gpt-4o",
  ]);
  assert.deepEqual(f.result().value, { data: "Selected gpt-4o" });
  const reopened = await startServer({ dataDir: f.dataDir });
  try {
    assert.deepEqual(await reopened.getGlobalSettings(), {});
  } finally {
    await reopened.stop();
  }
});

test("run preserves saved thinking settings and never falls back to its default model override", async (t) => {
  const requests = scriptedModels(t);
  const f = await fixture(
    t,
    `export default {kind:"agent",instructions:"Reply briefly.",thinking:"high"};`,
    "agent",
  );
  const input = '{"prompt":"Confirm."}';
  assert.equal(await f.run({ input, model: "openai/gpt-4o-mini" }), 1);
  assert.match(
    f.result().execution.error.message,
    /No Agent model is configured/,
  );
  assert.deepEqual(requests, []);
  const saved = { thinkingHigh: { id: "openai/gpt-4o" } };
  const settings = await startServer({ dataDir: f.dataDir });
  try {
    await settings.setGlobalSettings(saved);
  } finally {
    await settings.stop();
  }
  f.stdout.length = 0;
  assert.equal(await f.run({ input, model: "openai/gpt-4o-mini" }), 0);
  assert.deepEqual(f.result().value, { data: "Selected gpt-4o" });
  f.stdout.length = 0;
  assert.equal(await f.run({ input, thinkingHighModel: "openai/gpt-4.1" }), 0);
  assert.deepEqual(f.result().value, { data: "Selected gpt-4.1" });
  assert.deepEqual(requests, ["gpt-4o", "gpt-4.1"]);
  const reopened = await startServer({ dataDir: f.dataDir });
  try {
    assert.deepEqual(await reopened.getGlobalSettings(), saved);
  } finally {
    await reopened.stop();
  }
});

test("human output shows named file, file-list and folder artifacts for a void Code result", async (t) => {
  const f = await fixture(
    t,
    `import {mkdir} from "node:fs/promises";
    export default {kind:"code",async fn(_,ctx){
      await mkdir(ctx.workDir+"/bundle");
      await ctx.fs.write({path:"first.txt",content:"first"});
      await ctx.fs.write({path:"second.txt",content:"second"});
      await ctx.fs.write({path:"bundle/item.txt",content:"item"});
    }};`,
    "code",
    {
      report: { type: "file", path: "first.txt" },
      copies: { type: "files", paths: ["first.txt", "second.txt"] },
      bundle: { type: "folder", path: "bundle" },
    },
  );
  assert.equal(await f.run({ json: false }), 0);
  assert.deepEqual(f.stdout, []);
  assert.ok(
    f.stderr.includes(`Output report: ${join(f.workDir, "first.txt")}`),
  );
  assert.ok(
    f.stderr.includes(`Output copies: ${join(f.workDir, "first.txt")}`),
  );
  assert.ok(
    f.stderr.includes(`Output copies: ${join(f.workDir, "second.txt")}`),
  );
  assert.ok(f.stderr.includes(`Output bundle: ${join(f.workDir, "bundle")}`));
  assert.equal(
    f.stderr.some((line) => line.startsWith("Delivered:")),
    false,
  );

  const partial = await fixture(
    t,
    'export default {kind:"code",async fn(_,ctx){await ctx.fs.write({path:"available.txt",content:"available"});}};',
    "code",
    {
      copies: { type: "files", paths: ["available.txt", "missing.txt"] },
    },
  );
  assert.equal(await partial.run({ json: false }), 1);
  assert.deepEqual(partial.stdout, []);
  assert.ok(
    partial.stderr.includes(
      `Output copies: ${join(partial.workDir, "available.txt")}`,
    ),
  );
  assert.equal(
    partial.stderr.some(
      (line) =>
        line === `Output copies: ${join(partial.workDir, "missing.txt")}`,
    ),
    false,
  );
  assert.ok(
    partial.stderr.some((line) => line.startsWith("Output incomplete: copies")),
  );
});

test("run preserves Code business objects and emits one complete JSON result with deliveries", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(input,ctx){ await ctx.fs.save({path:"answer.txt",content:input.prompt}); return {data:input.prompt,error:"ordinary business field"}; }};`,
  );
  assert.equal(await f.run({ input: '{"prompt":"hello"}' }), 0);
  const result = f.result();
  assert.deepEqual(result.execution, { status: "succeeded" });
  assert.deepEqual(result.value, {
    data: "hello",
    error: "ordinary business field",
  });
  assert.equal(result.files[0].path, join(f.workDir, "answer.txt"));
  assert.equal(await readFile(result.files[0].path, "utf8"), "hello");
  assert.ok(f.stderr.some((line) => line.startsWith("Delivered: ")));
  const reopened = await startServer({ dataDir: f.dataDir });
  try {
    assert.deepEqual(await reopened.getRunResult(result.runId), {
      status: "ready",
      result,
    });
  } finally {
    await reopened.stop();
  }
  f.stdout.length = 0;
  await mkdir(join(f.root, "second"));
  assert.equal(
    await f.run({
      json: false,
      input: '{"prompt":"second"}',
      workDir: join(f.root, "second"),
    }),
    0,
  );
  assert.deepEqual(JSON.parse(f.stdout[0] as string), {
    data: "second",
    error: "ordinary business field",
  });
});

test("run reads file/stdin JSON and rejects malformed input before creating a server", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",fn(input){ return input.prompt; }};`,
  );
  const file = join(f.root, "input.json");
  const text = "中文�🌍";
  const bytes = Buffer.from(JSON.stringify({ prompt: text }));
  await writeFile(file, bytes);
  assert.equal(await f.run({ inputFile: file }), 0);
  assert.equal(f.result().value, text);
  f.stdout.length = 0;
  const split = bytes.indexOf("中") + 1;
  assert.equal(
    await f.run(
      { inputFile: "-" },
      {
        stdin: Readable.from([bytes.subarray(0, split), bytes.subarray(split)]),
      },
    ),
    0,
  );
  assert.equal(f.result().value, text);
  f.stdout.length = 0;
  const dataDir = join(f.root, "never-created");
  assert.equal(
    await f.run({
      input: '{"secret":"do-not-echo"',
      dataDir,
    }),
    2,
  );
  assert.deepEqual(JSON.parse(f.stdout[0] as string), {
    command: "run",
    error: { code: "INPUT_ERROR", message: "Input must contain valid JSON." },
  });
  await assert.rejects(access(dataDir), { code: "ENOENT" });
  assert.doesNotMatch([...f.stdout, ...f.stderr].join("\n"), /do-not-echo/);
  const invalid = Buffer.from([0x22, 0xff, 0x22]);
  await writeFile(file, invalid);
  for (const inputFile of [file, "-"]) {
    f.stdout.length = 0;
    assert.equal(
      await f.run({ inputFile, dataDir }, { stdin: Readable.from([invalid]) }),
      2,
    );
    const { error } = JSON.parse(f.stdout[0] as string);
    assert.equal(error.code, "INPUT_ERROR");
    assert.match(error.message, /UTF-8/);
    await assert.rejects(access(dataDir), { code: "ENOENT" });
  }
});

test("run separates Workflow business errors, execution failure and incomplete outputs", async (t) => {
  const business = await fixture(
    t,
    `export default {kind:"workflow",steps:[{name:"decide",exec:{kind:"code",fn(){return "insufficient source";}},output:{transform(value){return {error:value};}}}]};`,
    "workflow",
  );
  assert.equal(await business.run({ json: false }), 1);
  assert.deepEqual(business.stdout, ["Business error: insufficient source"]);
  const failed = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){await ctx.fs.save({path:"saved.txt",content:"kept"});await ctx.fs.save({path:"saved.txt",content:"conflict"});}};`,
  );
  assert.equal(await failed.run(), 1);
  assert.equal(failed.result().execution.status, "failed");
  assert.equal(failed.result().files.length, 1);
  assert.equal(
    await readFile(join(failed.workDir, "saved.txt"), "utf8"),
    "kept",
  );
  const incomplete = await fixture(
    t,
    `export default {kind:"code",fn(){return "computed";}};`,
    "code",
    { report: { type: "file", path: "missing.txt" } },
  );
  assert.equal(await incomplete.run(), 1);
  assert.equal(incomplete.result().execution.status, "succeeded");
  assert.equal(incomplete.result().outputs.status, "incomplete");
});

test("run explains missing model configuration without invoking a provider", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"agent",instructions:"Respond briefly."};`,
    "agent",
  );
  assert.equal(await f.run({ input: '{"prompt":"hello"}' }), 1);
  const result = f.result();
  assert.equal(result.execution.status, "failed");
  assert.match(result.execution.error.message, /model/i);
  f.stdout.length = 0;
  assert.equal(await f.run({ input: '{"prompt":"hello"}', json: false }), 1);
  assert.ok(f.stderr.includes(result.execution.error.info));
});

test("human validation errors show field issues without raw input", async (t) => {
  const f = await fixture(
    t,
    'export default {kind:"code",fn(){return "unused";}};',
  );
  assert.equal(
    await f.run({
      input: '{"prompt":42,"private":"do-not-echo-this"}',
      json: false,
    }),
    1,
  );
  assert.ok(
    f.stderr.some((line) => /prompt:.*string/i.test(line)),
    f.stderr.join("\n"),
  );
  assert.doesNotMatch(
    [...f.stdout, ...f.stderr].join("\n"),
    /do-not-echo-this/,
  );
  assert.deepEqual(f.stdout, []);
});

test("human failures explain the underlying cause while JSON preserves the Kernel result", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){return await ctx.fs.read({path:"missing-report.txt"});}};`,
  );
  assert.equal(await f.run({ json: false }), 1);
  assert.deepEqual(f.stdout, []);
  assert.ok(f.stderr.includes("failed: File operation failed"));
  assert.ok(
    f.stderr.some((line) => /Cause:.*ENOENT.*missing-report\.txt/.test(line)),
    f.stderr.join("\n"),
  );
  assert.doesNotMatch(f.stderr.join("\n"), /\n\s+at /);
  f.stderr.length = 0;
  assert.equal(await f.run(), 1);
  const result = f.result();
  assert.equal(result.execution.error.message, "File operation failed");
  assert.match(
    result.execution.error.cause.message,
    /ENOENT.*missing-report\.txt/,
  );
  assert.equal(result.execution.error.details.code, "ENOENT");
  assert.ok(!f.stderr.some((line) => line.startsWith("Cause:")));
  const reopened = await startServer({ dataDir: f.dataDir });
  try {
    assert.deepEqual(await reopened.getRunResult(result.runId), {
      status: "ready",
      result,
    });
  } finally {
    await reopened.stop();
  }
  await writeFile(
    join(f.directory, "main.js"),
    `export default {kind:"code",fn(){throw new Error("Code execution failed");}};`,
  );
  f.stdout.length = 0;
  f.stderr.length = 0;
  assert.equal(await f.run({ json: false }), 1);
  assert.ok(f.stderr.includes("failed: Code execution failed"));
  assert.ok(!f.stderr.some((line) => line.startsWith("Cause:")));
  await writeFile(
    join(f.directory, "main.js"),
    `throw new Error("fixture module could not initialize"); export default {kind:"code",fn(){}};`,
  );
  f.stderr.length = 0;
  assert.equal(await f.run({ json: false }), 1);
  assert.ok(f.stderr.includes("Cause: fixture module could not initialize"));
});

test("run passes only explicitly named host environment values to Code", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",fn(){return {provided:process.env.INTLOOM_CLI_PUBLIC_CONFIG,unselected:process.env.INTLOOM_CLI_SECRET===undefined};}};`,
  );
  const originalConfig = process.env.INTLOOM_CLI_PUBLIC_CONFIG;
  const originalSecret = process.env.INTLOOM_CLI_SECRET;
  process.env.INTLOOM_CLI_PUBLIC_CONFIG = "selected business configuration";
  process.env.INTLOOM_CLI_SECRET = "never-forward-this-secret";
  t.after(() => {
    if (originalConfig === undefined)
      delete process.env.INTLOOM_CLI_PUBLIC_CONFIG;
    else process.env.INTLOOM_CLI_PUBLIC_CONFIG = originalConfig;
    if (originalSecret === undefined) delete process.env.INTLOOM_CLI_SECRET;
    else process.env.INTLOOM_CLI_SECRET = originalSecret;
  });
  assert.equal(await f.run({ env: ["INTLOOM_CLI_PUBLIC_CONFIG"] }), 0);
  assert.deepEqual(f.result().value, {
    provided: "selected business configuration",
    unselected: true,
  });
  assert.doesNotMatch(
    [...f.stdout, ...f.stderr].join("\n"),
    /never-forward-this-secret/,
  );
  delete process.env.INTLOOM_CLI_PUBLIC_CONFIG;
  f.stdout.length = 0;
  assert.equal(await f.run({ env: ["INTLOOM_CLI_PUBLIC_CONFIG"] }), 2);
  assert.equal(JSON.parse(f.stdout[0] as string).error.code, "INPUT_ERROR");
  assert.doesNotMatch(f.stdout[0] as string, /selected business configuration/);
  for (const json of [false, true]) {
    f.stdout.length = 0;
    f.stderr.length = 0;
    assert.equal(await f.run({ env: ["TOKEN=do-not-print"], json }), 2);
    const message = json
      ? JSON.parse(f.stdout[0] as string).error.message
      : f.stderr.join("\n");
    assert.match(message, /variable name/i);
    assert.doesNotMatch([...f.stdout, ...f.stderr].join("\n"), /do-not-print/);
  }
});

test("interactive questions retry schema errors and require explicit confirmation", {
  timeout: 20_000,
}, async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){
    const text=await ctx.user.ask({question:"Name?",mode:"text",schema:{type:"string",minLength:2}});
    const confirm=await ctx.user.ask({question:"Proceed?",mode:"confirm"});
    const single=await ctx.user.ask({question:"One?",mode:"single",options:[{value:"a",label:"Alpha"},{value:"b",label:"Beta"}]});
    const multiple=await ctx.user.ask({question:"Many?",mode:"multiple",options:[{value:"a",label:"Alpha"},{value:"b",label:"Beta"}]});
    const custom=await ctx.user.ask({question:"Custom?",mode:"single",allowCustom:true,options:[{value:"a",label:"Alpha"}]});
    const numeric=await ctx.user.ask({question:"ID?",mode:"single",options:[{value:"100",label:"One hundred"},{value:"200",label:"Two hundred"}]});
    const skip=await ctx.user.ask({question:"Optional?",mode:"text",allowSkip:true});
    return {text,confirm,single,multiple,custom,numeric,skip}; }};`,
  );
  const stdin = new PassThrough();
  t.after(() => stdin.destroy());
  const answers = [
    "x",
    "Ada",
    "",
    "no",
    "2",
    "1,2",
    "/custom Gamma",
    "100",
    "/skip",
  ];
  assert.equal(
    await f.run(
      {},
      {
        terminal: true,
        stdin,
        stderr(text) {
          f.stderr.push(text);
          if (text === "> ") stdin.write(`${answers.shift()}\n`);
        },
      },
    ),
    0,
  );
  assert.equal(answers.length, 0);
  assert.ok(f.stderr.some((line) => line.startsWith("Invalid answer")));
  assert.ok(
    f.stderr.some((line) => line.includes("empty answer does not confirm")),
  );
  assert.deepEqual(f.result().value, {
    text: { status: "answered", value: "Ada" },
    confirm: { status: "answered", value: false },
    single: { status: "answered", value: { kind: "option", value: "b" } },
    multiple: {
      status: "answered",
      value: [
        { kind: "option", value: "a" },
        { kind: "option", value: "b" },
      ],
    },
    custom: { status: "answered", value: { kind: "custom", text: "Gamma" } },
    numeric: { status: "answered", value: { kind: "option", value: "100" } },
    skip: { status: "skipped" },
  });
});

test("noninteractive questions and exhausted input cancel and finalize instead of hanging", {
  timeout: 20_000,
}, async (t) => {
  for (const mode of ["pipe", "json-stdin", "eof"] as const) {
    const f = await fixture(
      t,
      `export default {kind:"code",async fn(_,ctx){return await ctx.user.ask({question:"Approve?",mode:"confirm"});}};`,
    );
    assert.equal(
      await f.run(mode === "json-stdin" ? { inputFile: "-" } : {}, {
        terminal: mode !== "pipe",
        stdin: Readable.from(mode === "json-stdin" ? ["{}"] : []),
      }),
      1,
    );
    assert.equal(f.result().execution.status, "cancelled");
    assert.ok(
      f.stderr.some((line) => /interactive terminal|Input closed/.test(line)),
    );
  }
});

test("concurrent business questions are answered one at a time", {
  timeout: 15_000,
}, async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){return await Promise.all([
    ctx.user.ask({question:"First?",mode:"text"}),ctx.user.ask({question:"Second?",mode:"confirm"})
  ]);}};`,
  );
  const stdin = new PassThrough();
  t.after(() => stdin.destroy());
  const answers = ["Ada", "yes"];
  assert.equal(
    await f.run(
      {},
      {
        terminal: true,
        stdin,
        stderr(text) {
          f.stderr.push(text);
          if (text === "> ") stdin.write(`${answers.shift()}\n`);
        },
      },
    ),
    0,
  );
  assert.deepEqual(f.result().value, [
    { status: "answered", value: "Ada" },
    { status: "answered", value: true },
  ]);
  assert.equal(answers.length, 0);
});

test("signals release stdin input and a still-loading inspection", {
  timeout: 15_000,
}, async (t) => {
  const input = await fixture(
    t,
    'export default {kind:"code",fn(){return "unused";}};',
  );
  const stdin = new PassThrough();
  t.after(() => stdin.destroy());
  const reading = input.run({ inputFile: "-" }, { stdin });
  input.controller.abort("SIGINT");
  assert.equal(await reading, 130);
  assert.equal(stdin.listenerCount("data"), 0);
  assert.equal(stdin.listenerCount("end"), 0);
  assert.equal(JSON.parse(input.stdout[0] as string).error.code, "CLI_ERROR");

  const loading = await fixture(t, "");
  const marker = join(loading.root, "inspection.pid");
  await writeFile(
    join(loading.directory, "main.js"),
    `import {writeFile} from "node:fs/promises"; await writeFile(${JSON.stringify(marker)},String(process.pid)); await new Promise(()=>{}); export default {kind:"code",fn(){}};`,
  );
  const running = loading.run();
  let pid = 0;
  await t.waitFor(
    async () => {
      const candidate = Number(await readFile(marker, "utf8"));
      assert.ok(Number.isInteger(candidate) && candidate > 0);
      pid = candidate;
    },
    { timeout: 8000 },
  );
  loading.controller.abort("SIGINT");
  assert.equal(await running, 130);
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  const reopened = await startServer({ dataDir: loading.dataDir });
  await reopened.stop();
});

test("pasted answers remain available for subsequent questions", {
  timeout: 10_000,
}, async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){return await Promise.all([
    ctx.user.ask({question:"First?",mode:"text"}),ctx.user.ask({question:"Second?",mode:"confirm"})
  ]);}};`,
  );
  const stdin = new PassThrough();
  t.after(() => stdin.destroy());
  let pasted = false;
  const emergency = setTimeout(() => f.controller.abort("SIGINT"), 2500);
  try {
    assert.equal(
      await f.run(
        {},
        {
          terminal: true,
          stdin,
          stderr(text) {
            f.stderr.push(text);
            if (text === "> " && !pasted) {
              pasted = true;
              stdin.write("Ada\nyes\n");
            }
          },
        },
      ),
      0,
    );
  } finally {
    clearTimeout(emergency);
  }
  assert.deepEqual(f.result().value, [
    { status: "answered", value: "Ada" },
    { status: "answered", value: true },
  ]);
});

test("an entry failure ends an unanswered interactive prompt", {
  timeout: 10_000,
}, async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){
    void ctx.user.ask({question:"Waiting?",mode:"confirm"}).catch(()=>{});
    await new Promise(resolve=>setTimeout(resolve,100)); throw new Error("failed while asking");
  }};`,
  );
  const stdin = new PassThrough();
  t.after(() => stdin.destroy());
  const emergency = setTimeout(() => f.controller.abort("SIGINT"), 2000);
  try {
    assert.equal(await f.run({}, { terminal: true, stdin }), 1);
  } finally {
    clearTimeout(emergency);
  }
  assert.ok(f.stderr.includes("Waiting?"));
  assert.equal(f.result().execution.status, "failed");
  assert.match(f.result().execution.error.cause.message, /failed while asking/);
});

test("signals cancel a waiting question, await finalization and preserve the signal exit code", {
  timeout: 20_000,
}, async (t) => {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    const f = await fixture(
      t,
      `export default {kind:"code",async fn(_,ctx){await ctx.fs.save({path:"before.txt",content:"kept"});return await ctx.user.ask({question:"Waiting?",mode:"confirm"});}};`,
    );
    const stdin = new PassThrough();
    t.after(() => stdin.destroy());
    assert.equal(
      await f.run(
        {},
        {
          terminal: true,
          stdin,
          stderr(text) {
            f.stderr.push(text);
            if (text === "> ") f.controller.abort(signal);
          },
        },
      ),
      signal === "SIGINT" ? 130 : 143,
    );
    assert.equal(f.result().execution.status, "cancelled");
    assert.equal(f.result().files.length, 1);
    const reopened = await startServer({ dataDir: f.dataDir });
    try {
      assert.equal(
        (await reopened.getRunResult(f.result().runId)).status,
        "ready",
      );
    } finally {
      await reopened.stop();
    }
  }
});
