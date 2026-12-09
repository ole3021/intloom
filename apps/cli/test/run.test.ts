import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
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
import { openKernelData } from "../../../packages/kernel/dist/data.js";
import { listenKernel } from "../../../packages/kernel/dist/service/http.js";
import { acquireKernel, probeKernel } from "@intloom/kernel/client";
import { outcome } from "@intloom/loom-sdk";
import { runLoom, type RunHost, type RunOptions } from "../src/run.ts";
import { manage } from "../src/manage.ts";

async function fixture(
  t: TestContext,
  source: string,
  kind = "code",
  output = {},
) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-cli-run-")),
  );
  const directory = join(root, "loom");
  const dataDir = join(root, "data");
  t.after(async () => {
    try {
      await (await probeKernel({ dataDir }))?.call("stop", { force: true });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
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
  const submit = (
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
  const run = async (
    options: Partial<RunOptions> = {},
    host: Partial<RunHost> = {},
  ) => {
    const receipt: string[] = [];
    const code = await submit(options, {
      ...host,
      stdout: (text) => receipt.push(text),
    });
    if (code !== 0) {
      stdout.push(...receipt);
      return code;
    }
    assert.ok(receipt[0]);
    const runId =
      options.json === false ? receipt[0] : JSON.parse(receipt[0]).runId;
    const io: RunHost = {
      stderr: (text) => stderr.push(text),
      terminal: false,
      signal: controller.signal,
      ...host,
      stdout: (text) => {
        if (options.json === false) stdout.push(text);
      },
    };
    const watched = await manage(
      "open",
      [runId],
      { json: false, dataDir },
      options.json !== false && !host.terminal
        ? { ...io, stderr: () => {} }
        : io,
    );
    if (options.json === false || io.signal?.aborted) return watched;
    return manage(
      "result",
      [runId],
      { json: true, dataDir },
      { ...io, stdout: (text) => stdout.push(text) },
    );
  };
  const result = () => {
    assert.equal(stdout.length, 1, stdout.join("\n"));
    return JSON.parse(stdout[0] as string).result?.outcome;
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
    submit,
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
    if (request.url.startsWith("http://127.0.0.1:"))
      return originalFetch(input, init);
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

test("the shared service selects all four configured model purposes within a Workflow", async (t) => {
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
  await listenKernel({ dataDir: f.dataDir });
  const client = await acquireKernel({ dataDir: f.dataDir });
  const settings = {
    default: { id: "openai/gpt-4o-mini" },
    thinkingLow: { id: "openai/gpt-4.1-mini" },
    thinkingMedium: { id: "openai/gpt-4.1" },
    thinkingHigh: { id: "openai/gpt-4o" },
  };
  await client.call("setSettings", { scope: "global", settings });
  assert.equal(
    await f.run({
      input: '{"prompt":"Begin."}',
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
  assert.equal(f.result().value, "Selected gpt-4o");
  assert.deepEqual(
    await client.call("getSettings", { scope: "global" }),
    settings,
  );
});

test("Loom settings apply only to that binding and a default model cannot supply a thinking purpose", async (t) => {
  const requests = scriptedModels(t);
  const f = await fixture(
    t,
    `export default {kind:"agent",instructions:"Reply briefly.",thinking:"high"};`,
    "agent",
  );
  const input = '{"prompt":"Confirm."}';
  await listenKernel({ dataDir: f.dataDir });
  const client = await acquireKernel({ dataDir: f.dataDir });
  await client.call("setSettings", {
    scope: "global",
    settings: { default: { id: "openai/gpt-4o-mini" } },
  });
  assert.equal(await f.run({ input }), 1);
  assert.equal(f.result(), undefined);
  assert.match(
    JSON.parse(f.stdout[0] as string).error.message,
    /Missing model configuration: thinkingHigh/,
  );
  assert.deepEqual(requests, []);
  const saved = { thinkingHigh: { id: "openai/gpt-4o" } };
  const { loom } = await client.call("loadLoom", { directory: f.directory });
  await client.call("setSettings", { scope: "global", settings: saved });
  f.stdout.length = 0;
  assert.equal(await f.run({ input }), 0);
  assert.equal(f.result().value, "Selected gpt-4o");
  f.stdout.length = 0;
  await client.call("setSettings", {
    scope: "loom",
    loom,
    settings: { thinkingHigh: { id: "openai/gpt-4.1" } },
  });
  assert.equal(await f.run({ input }), 0);
  assert.equal(f.result().value, "Selected gpt-4.1");
  assert.deepEqual(requests, ["gpt-4o", "gpt-4.1"]);
  assert.deepEqual(
    await client.call("getSettings", { scope: "global" }),
    saved,
  );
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
  assert.equal(await partial.run({ json: false }), 0);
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
  assert.deepEqual(result.status, { kind: "ended", reason: "completed" });
  assert.deepEqual(result.value, {
    data: "hello",
    error: "ordinary business field",
  });
  assert.equal(result.files[0].path, join(f.workDir, "answer.txt"));
  assert.equal(await readFile(result.files[0].path, "utf8"), "hello");
  assert.deepEqual(f.stderr, []);
  const reopened = await openKernelData({ dataDir: f.dataDir });
  try {
    assert.deepEqual(await reopened.getRunOutcome(result.runId), {
      status: "ready",
      outcome: result,
    });
  } finally {
    await reopened.close();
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

test("human output renders SDK items in order and treats a location as a hint, not a delivery", async (t) => {
  const f = await fixture(
    t,
    `
    import {outcome} from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk"))};
    export default {kind:"code",fn(){return outcome({
      summary:"Report available",items:[
        {label:"Report",text:"Markdown",path:"report.md"},{label:"Folder",text:"External location",path:"/shared/reports"},{label:"Mail",text:"Not confirmed"}
      ],data:{status:"failed"}
    });}};`,
  );
  assert.equal(await f.run({ json: false }), 0);
  assert.deepEqual(f.stdout, [
    "Report available",
    "Report: Markdown",
    `  Location: ${join(f.workDir, "report.md")}`,
    "Folder: External location",
    "  Location: /shared/reports",
    "Mail: Not confirmed",
  ]);
  assert.ok(!f.stderr.some((line) => line.startsWith("Delivered:")));
});

test("a terminal Step preserves falsy JSON, nested outcomes and unrecognized display formats", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"workflow",steps:[{name:"decide",
    exec:{kind:"code",fn(input){return JSON.parse(input.prompt);}},
    output:{transform(value){return {error:value};}}
  }]};`,
    "workflow",
  );
  const display = outcome({ summary: "Nested only" });
  for (const value of [
    null,
    false,
    0,
    { data: display },
    { ...display, summary: " " },
    { ...display, format: "intloom.loom-outcome/v2" },
  ]) {
    f.stdout.length = 0;
    assert.equal(
      await f.run({
        json: false,
        input: JSON.stringify({ prompt: JSON.stringify(value) }),
      }),
      0,
    );
    assert.deepEqual(JSON.parse(f.stdout[0] as string), value);
  }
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

test("a business refusal or a missing declared output does not fail a completed Run", async (t) => {
  const business = await fixture(
    t,
    `export default {kind:"workflow",steps:[{name:"decide",exec:{kind:"code",fn(){return "insufficient source";}},output:{transform(value){return {error:value};}}}]};`,
    "workflow",
  );
  assert.equal(await business.run({ json: false }), 0);
  assert.deepEqual(business.stdout, ["insufficient source"]);
  assert.ok(business.stderr.includes("Status: ended (completed)"));
  const failed = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){await ctx.fs.save({path:"saved.txt",content:"kept"});await ctx.fs.save({path:"saved.txt",content:"conflict"});}};`,
  );
  assert.equal(await failed.run(), 1);
  assert.equal(failed.result().status.reason, "failed");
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
  assert.equal(await incomplete.run(), 0);
  assert.equal(incomplete.result().status.reason, "completed");
  assert.equal(incomplete.result().outputs.status, "incomplete");
});

test("run explains missing model configuration without invoking a provider", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"agent",instructions:"Respond briefly."};`,
    "agent",
  );
  assert.equal(await f.run({ input: '{"prompt":"hello"}' }), 1);
  assert.equal(f.result(), undefined);
  const { error } = JSON.parse(f.stdout[0] as string);
  assert.equal(error.code, "CLI_ERROR");
  assert.match(error.message, /Missing model configuration: default/);
  f.stdout.length = 0;
  assert.equal(await f.run({ input: '{"prompt":"hello"}', json: false }), 1);
  assert.ok(f.stderr.includes(error.message));
  assert.ok(f.stderr.some((line) => /configure/i.test(line)));
  assert.ok(!f.stderr.some((line) => line.startsWith("Run ")));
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
  assert.equal(result.error.message, "File operation failed");
  assert.match(result.error.cause.message, /ENOENT.*missing-report\.txt/);
  assert.equal(result.error.details.code, "ENOENT");
  assert.ok(!f.stderr.some((line) => line.startsWith("Cause:")));
  const reopened = await openKernelData({ dataDir: f.dataDir });
  try {
    assert.deepEqual(await reopened.getRunOutcome(result.runId), {
      status: "ready",
      outcome: result,
    });
  } finally {
    await reopened.close();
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
    "/false",
    "b",
    '["a","b"]',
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
  assert.ok(f.stderr.some((line) => line.includes("/true or /false")));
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

test("submitting with a pipe, JSON stdin or closed terminal leaves the original question open", {
  timeout: 20_000,
}, async (t) => {
  for (const mode of ["pipe", "json-stdin", "eof"] as const) {
    const f = await fixture(
      t,
      `export default {kind:"code",async fn(_,ctx){return await ctx.user.ask({question:"Approve?",mode:"confirm"});}};`,
    );
    assert.equal(
      await f.submit(mode === "json-stdin" ? { inputFile: "-" } : {}, {
        terminal: mode !== "pipe",
        stdin: Readable.from(mode === "json-stdin" ? ["{}"] : []),
      }),
      0,
    );
    assert.ok(f.stdout[0]);
    const { runId } = JSON.parse(f.stdout[0]);
    const client = await acquireKernel({ dataDir: f.dataDir });
    await t.waitFor(async () => {
      const state = await client.call("state", { runId });
      assert.ok(
        state.status === "found" && state.snapshot.state.questions.length === 1,
      );
    });
    assert.deepEqual(await client.call("result", { runId }), {
      status: "not-ready",
    });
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
  const answers = ["Ada", "/true"];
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

test("signals release stdin and detach the CLI from a loading inspection", {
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
  const client = await acquireKernel({ dataDir: loading.dataDir });
  assert.deepEqual((await client.call("runs", {})).entries, []);
  await client.call("stop", { force: true });
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});

test("EOF in a new Run form or stop confirmation does not submit the action", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(_,c){return await c.user.ask({mode:"text",question:"Keep working?"})}};`,
  );
  const client = await acquireKernel({ dataDir: f.dataDir });
  const io = {
    terminal: true,
    stdout: () => {},
    stderr: () => {},
    stdin: Readable.from([]),
  };
  const options = { dataDir: f.dataDir, json: false };
  assert.equal(await manage("open", [f.directory], options, io), 0);
  assert.deepEqual((await client.call("runs", {})).entries, []);
  assert.equal(await f.submit(), 0);
  assert.equal(
    await manage("kernel", ["stop"], options, {
      ...io,
      stdin: Readable.from([]),
    }),
    1,
  );
  assert.equal((await client.call("runs", { active: true })).entries.length, 1);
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
              stdin.write("Ada\n/true\n");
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
    `import {watch} from "node:fs/promises";
    export default {kind:"code",async fn(_,ctx){
    const watcher = watch(ctx.workDir);
    const release = watcher.next();
    void ctx.user.ask({question:"Waiting?",mode:"confirm"}).catch(()=>{});
    await release;
    await watcher.return();
    throw new Error("failed while asking");
  }};`,
  );
  const stdin = new PassThrough();
  t.after(() => stdin.destroy());
  assert.equal(
    await f.run(
      {},
      {
        terminal: true,
        stdin,
        signal: t.signal,
        stderr(text) {
          f.stderr.push(text);
          if (text === "> ")
            writeFileSync(join(f.workDir, "prompt-visible"), "");
        },
      },
    ),
    1,
  );
  assert.ok(f.stderr.some((line) => line.endsWith("Waiting?")));
  assert.equal(f.result().status.reason, "failed");
  assert.match(f.result().error.cause.message, /failed while asking/);
});

test("signals close the page, preserve its exit code and leave the same question answerable", {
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
    const client = await acquireKernel({ dataDir: f.dataDir });
    const {
      entries: [run],
    } = await client.call("runs", { active: true });
    assert.ok(run);
    assert.deepEqual(await client.call("result", { runId: run.runId }), {
      status: "not-ready",
    });
    const read = await client.call("state", { runId: run.runId });
    assert.ok(read.status === "found");
    assert.equal(read.snapshot.state.files.length, 1);
    const [q] = read.snapshot.state.questions;
    assert.ok(q);
    assert.deepEqual(
      await client.call("answer", {
        questionId: q.questionId,
        answer: { status: "answered", value: true },
      }),
      { status: "accepted" },
    );
  }
});
