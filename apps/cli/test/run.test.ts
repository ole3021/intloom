import { seal } from "../../../packages/kernel/test/fixtures/seal.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { selectProviderModels } from "../src/operations/provider.ts";
import { runCommand } from "../src/command/app.ts";
import { fileURLToPath } from "node:url";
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
import { Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { openKernelData } from "../../../packages/kernel/dist/data.js";
import { listenKernel } from "../../../packages/kernel/dist/service/http.js";
import { acquireKernel, probeKernel } from "@intloom/kernel/client";
import { outcome } from "@intloom/loom-sdk";
const executable = fileURLToPath(new URL("../dist/bin.js", import.meta.url));

function invoke(args: string[], stdin?: Readable) {
  const child = spawn(process.execPath, [executable, ...args], {
    env: { ...process.env, INTLOOM_CLI_LANG: "en" },
    timeout: 30_000,
  });
  let out = "",
    err = "";
  child.stdout.setEncoding("utf8").on("data", (data) => {
    out += data;
  });
  child.stderr.setEncoding("utf8").on("data", (data) => {
    err += data;
  });
  if (stdin) stdin.pipe(child.stdin);
  else child.stdin.end();
  return new Promise<{ out: string; err: string; code: number }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) =>
        code === null
          ? reject(new Error(err))
          : resolve({ out: out.trimEnd(), err: err.trimEnd(), code }),
      );
    },
  );
}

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
      loomProtocol: "0.8",
      package: { name: "@fixture/cli", version: "1.0.0" },
      name: "CLI fixture",
      entry: { module: "main.js", export: "default", kind },
      resources: [],
      skills: [],
      output,
    }),
  );
  const imports =
    kind === "workflow"
      ? `
    import {loomInputSchema,workflow,agent,code} from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk"))};
    import {z} from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk/zod"))};
  `
      : "";
  await writeFile(join(directory, "main.js"), imports + source);
  await seal(directory);
  const stdout: string[] = [];
  const stderr: string[] = [];
  async function run(
    options: {
      json?: boolean;
      input?: string;
      inputFile?: string;
      env?: string[];
      dataDir?: string;
      workDir?: string;
    } = {},
    host: { stdin?: Readable } = {},
  ) {
    const location = ["--data-dir", options.dataDir ?? dataDir];
    const submitted = await invoke(
      [
        "run",
        directory,
        ...(options.json === false ? ["--detach"] : []),
        "--work-dir",
        options.workDir ?? workDir,
        ...location,
        "--json",
        ...(options.env ?? []).flatMap((name) => ["--env", name]),
        ...(options.input === undefined ? [] : ["--input", options.input]),
        ...(options.inputFile === undefined
          ? []
          : ["--input-file", options.inputFile]),
      ],
      host.stdin,
    );
    if (submitted.code !== 0 || options.json !== false) {
      stdout.push(submitted.out);
      if (submitted.err) stderr.push(submitted.err);
      return submitted.code;
    }
    const { runId } = JSON.parse(submitted.out);
    const page = await invoke([runId, ...location]);
    if (page.out) stdout.push(page.out);
    if (page.err) stderr.push(...page.err.split("\n"));
    return page.code;
  }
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
    run,
    result,
  };
}

test("switching catalog mode preserves handwritten model metadata in both clients", () => {
  const modelHints = { review: { name: "Company" } };
  const config = { name: "Team", modelHints };
  const list = selectProviderModels(config, ["review", "summarize"]);
  assert.deepEqual(list, {
    name: "Team",
    models: { ...modelHints, summarize: {} },
  });
  assert.deepEqual(selectProviderModels(list, "follow"), config);
  assert.deepEqual(selectProviderModels(config, new Set()), {
    name: "Team",
    models: {},
  });
  assert.deepEqual(selectProviderModels(list, "manual"), { name: "Team" });
});

test("provider connections and individual model overrides work across all three settings scopes", async (t) => {
  const { dataDir, directory, workDir } = await fixture(
    t,
    'export default {kind:"code", fn:()=>42};',
  );
  const location = ["--data-dir", dataDir];
  async function call(args: string[], input?: unknown, status = 0) {
    const result = await invoke(
      [...args, ...location, "--json"],
      input === undefined ? undefined : Readable.from([JSON.stringify(input)]),
    );
    assert.equal(result.code, status, result.err || result.out);
    assert.equal(result.err, "");
    const receipt = JSON.parse(result.out);
    assert.equal(receipt.command, args[0]);
    return status === 0 ? receipt.result : receipt.error;
  }
  const type = "openai_compatible";
  const instance = "work";
  const provider = (command: string, ...flags: string[]) => [
    "provider",
    command,
    type,
    instance,
    ...flags,
  ];
  const catalog = await call(["provider", "catalog", type]);
  assert.deepEqual(Object.keys(catalog.providers), [type]);
  assert.equal(catalog.providers[type].fields.baseUrl.required, true);
  const baseUrl = "http://127.0.0.1:8888/v1";
  const first = await call([
    "provider",
    "add",
    type,
    "--base-url",
    baseUrl,
    "--auth-method",
    "none",
  ]);
  assert.ok(first.instance);
  assert.equal(first.catalogSource, "manual");
  assert.deepEqual(first.models, []);
  const model = "team/chat";
  const metadata = {
    capabilities: { reasoning: true, tools: false },
    limits: { contextWindowTokens: 500000 },
    parameters: {
      reasoningEffort: { choices: ["low", "high"], default: "low" },
    },
  };
  const add = ["provider", "add", type, "--id", instance, "--input-file", "-"];
  const invalid = await call(add, { apiKey: "private-input" }, 2);
  assert.equal(invalid.code, "INPUT_ERROR");
  assert.doesNotMatch(JSON.stringify(invalid), /private-input/);
  await call(add, {
    name: "Work",
    baseUrl,
    authMethod: "none",
    models: { [model]: metadata },
  });
  assert.equal((await call(["provider", "list", type])).length, 2);
  await call(
    provider("update", "--name", "Team", "--model", model, "--model", "beta"),
  );
  const current = await call(provider("show"));
  assert.deepEqual(current.config, {
    name: "Team",
    baseUrl,
    authMethod: "none",
    models: { [model]: metadata, beta: {} },
  });
  assert.deepEqual(
    (await call(provider("models", "--refresh"))).models,
    current.models,
  );
  const listed = await invoke([...provider("models"), ...location]);
  assert.match(listed.out, /contextWindowTokens=500000/);
  assert.match(
    listed.out,
    /reasoningEffort=low\|high\s+\(Catalog default low\)/,
  );
  assert.equal(
    (await call(provider("login", "--stdin"), "unused", 2)).code,
    "USAGE_ERROR",
  );
  assert.equal(
    (await call(provider("logout"), undefined, 2)).code,
    "USAGE_ERROR",
  );

  const global = { type, instance, model };
  for (const args of [
    ["config", "inherit", "thinkingMedium"],
    ["config", "model", "reasoning_high", type, instance, model],
  ]) {
    const invalid = await call(args, undefined, 2);
    assert.equal(invalid.code, "USAGE_ERROR");
    assert.match(invalid.message, /default.*reasoning.*coding/);
  }
  await call(["config", "model", "default", type, instance, model]);
  const project = ["--project", workDir];
  const standalone = ["--loom", directory];
  const selectProjectModel = [
    "config",
    "model",
    "default",
    type,
    instance,
    "beta",
    ...project,
  ];
  const missing = await call(selectProjectModel, undefined, 1);
  assert.match(missing.message, /intloom project init/);
  assert.equal((await call(["init", workDir])).status, "created");
  await call(selectProjectModel);
  const projectFile = JSON.parse(
    await readFile(join(workDir, "intloom.json"), "utf8"),
  );
  assert.deepEqual(projectFile.models.default, { ...global, model: "beta" });
  assert.deepEqual(
    (await call(["config", "show", "--effective", ...project])).models.default,
    { model: projectFile.models.default, source: "project" },
  );
  await call(
    ["config", "set", ...standalone, "--input-file", "-"],
    { thinkingHigh: { id: "legacy/high" } },
    2,
  );
  await call(["config", "set", ...standalone, "--input-file", "-"], {
    workDir,
  });
  const reasoning = [
    "config",
    "model",
    "reasoning",
    type,
    instance,
    model,
    ...standalone,
    "--effort",
  ];
  await call([...reasoning, "@service"]);
  assert.deepEqual((await call(["config", "show", ...standalone])).reasoning, {
    ...global,
    options: { reasoningEffort: null },
  });
  const display = await invoke(["config", "show", ...standalone, ...location]);
  assert.match(display.out, /reasoningEffort=@service/);
  await call([...reasoning, "@author"]);
  assert.deepEqual(
    (await call(["config", "show", ...standalone])).reasoning,
    global,
  );
  await call([...reasoning, "high"]);
  await call([...reasoning, "invalid"], undefined, 1);
  await call([
    "config",
    "model",
    "coding",
    type,
    instance,
    "beta",
    ...standalone,
  ]);
  const selected = { ...global, options: { reasoningEffort: "high" } };
  assert.deepEqual(
    (await call(["config", "show", "--effective", ...standalone])).models,
    {
      default: { source: "global", model: global },
      reasoning: { source: "loom", model: selected },
      coding: { source: "loom", model: { ...global, model: "beta" } },
    },
  );
  const text = await invoke([
    "config",
    "show",
    "--effective",
    ...standalone,
    ...location,
  ]);
  assert.match(text.out, /team\/chat.*\(Global\)/);
  assert.match(text.out, /reasoningEffort=high.*\(Loom\)/);
  await call(["config", "inherit", "reasoning", ...standalone]);
  await call(["config", "inherit", "coding", ...standalone]);
  assert.deepEqual(await call(["config", "show", ...standalone]), {
    workDir,
  });
  await call(["config", "inherit", "default", ...project]);
  assert.deepEqual(
    (await call(["config", "show", "--effective", ...project])).models.default,
    { source: "global", model: global },
  );

  assert.deepEqual(
    (await call(provider("update", "--no-models"))).config.models,
    {},
  );
  assert.equal(
    (await call(provider("update", "--all-models"))).config.models,
    undefined,
  );
  await call(provider("remove"));
  const dangling = (await call(["config", "show", "--effective"])).models
    .default;
  assert.deepEqual(dangling.model, global);
  assert.ok(dangling.issue);
  await call(["config", "inherit", "default"]);
  assert.deepEqual(await call(["config", "show"]), {});
});

test("a lost submission reply can be looked up without replaying the request", async (t) => {
  const f = await fixture(t, 'export default {kind:"code", fn:()=>42};');
  const location = ["--data-dir", f.dataDir];
  const originalFetch = globalThis.fetch;
  let submissions = 0;
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async (input: Parameters<typeof originalFetch>[0], init?: RequestInit) => {
      const response = await originalFetch(input, init);
      if (response.url.endsWith("/startRun")) {
        submissions++;
        assert.equal(response.status, 200);
        await response.body?.cancel();
        throw new TypeError("Disconnected after acceptance");
      }
      return response;
    },
  );
  const output: string[] = [];
  const log = t.mock.method(console, "log", (line: string) =>
    output.push(line),
  );
  const code = await runCommand(["run", f.directory, ...location, "--json"]);
  log.mock.restore();
  fetch.mock.restore();
  assert.equal(code, 1, output.join("\n"));
  assert.equal(submissions, 1);
  assert.equal(output.length, 1);
  const { requestId, error } = JSON.parse(output[0] as string);
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  assert.equal(error.code, "CLI_ERROR");
  assert.ok(error.info.includes(`receipt ${requestId} --json`));
  const receipt = await invoke(["receipt", requestId, ...location, "--json"]);
  assert.equal(receipt.code, 0, receipt.err);
  const { result } = JSON.parse(receipt.out);
  assert.equal(result.status, "found");
  assert.equal(result.requestId, requestId);
  const duplicate = await invoke([
    "run",
    f.directory,
    ...location,
    "--request-id",
    requestId,
    "--json",
  ]);
  assert.equal(duplicate.code, 1);
  assert.deepEqual(JSON.parse(duplicate.out).error.details, {
    requestId,
    runId: result.runId,
  });
  const runs = await invoke(["runs", ...location, "--json"]);
  assert.deepEqual(
    JSON.parse(runs.out).result.entries.map(
      (row: { runId: string }) => row.runId,
    ),
    [result.runId],
  );
});

test("run and receipt expose both IDs and distinguish missing receipts", async (t) => {
  const f = await fixture(t, 'export default {kind:"code", fn:()=>42};');
  const location = ["--data-dir", f.dataDir];
  const requestId = randomUUID().toUpperCase();
  const pending = await invoke(["receipt", requestId, ...location]);
  assert.equal(pending.code, 1);
  assert.match(pending.err, /may still be in progress/);
  const accepted = await invoke([
    "run",
    "--detach",
    f.directory,
    ...location,
    "--request-id",
    requestId,
    "--json",
  ]);
  assert.equal(accepted.code, 0, accepted.err);
  const { runId } = JSON.parse(accepted.out);
  assert.deepEqual(JSON.parse(accepted.out), {
    command: "run",
    entryId: "main",
    runId,
    requestId,
  });
  const read = await invoke(["receipt", requestId, ...location]);
  assert.equal(read.code, 0);
  assert.ok(read.out.includes(`Request ID  ${requestId}`));
  assert.ok(read.out.includes(`state ${runId}`));
  const state = await invoke([
    "state",
    runId.toUpperCase(),
    ...location,
    "--json",
  ]);
  assert.equal(state.code, 0, state.err);
  assert.equal(JSON.parse(state.out).result.snapshot.state.runId, runId);
});

test("run delivers the same business result as wait, with details kept in result", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn({prompt},ctx){
      await ctx.fs.write({deliver:true,path:"notes.md",content:"Minutes",overwrite:true});
      if(prompt==="fail") throw new Error("Archive unavailable");
      return {format:"intloom.loom-outcome/v1",summary:"Minutes prepared",
        items:[{label:"Notes",text:"Markdown",path:"notes.md"}],data:"hidden"};
    }};`,
  );
  const location = ["--data-dir", f.dataDir];
  const args = ["run", f.directory, "--work-dir", f.workDir, ...location];
  const first = await invoke(args);
  assert.equal(first.code, 0, first.err);
  assert.equal(
    first.out,
    `Minutes prepared\nNotes  Markdown\nCreated  ${join(f.workDir, "notes.md")}`,
  );
  const machine = await invoke([...args, "--json"]);
  assert.equal(machine.code, 0);
  assert.equal(machine.err, "");
  const { runId, requestId, result } = JSON.parse(machine.out);
  assert.equal(result.outcome.runId, runId);
  assert.equal(result.reason, "completed");
  assert.equal(result.outcome.value.data, "hidden");
  const receipt = await invoke(["receipt", requestId, ...location, "--json"]);
  assert.equal(JSON.parse(receipt.out).result.runId, runId);
  const wait = await invoke(["wait", runId, ...location]);
  assert.equal(wait.out, first.out.replace("Created", "Overwritten"));
  const explicit = await invoke(["result", runId, ...location]);
  assert.ok(explicit.out.includes(runId));
  assert.ok(explicit.out.includes(result.outcome.buildId));
  const failed = await invoke([...args, "--prompt", "fail"]);
  assert.equal(failed.code, 1);
  assert.equal(failed.out, "");
  assert.match(failed.err, /Archive unavailable/);
  assert.ok(failed.err.includes(join(f.workDir, "notes.md")));
  assert.ok(failed.err.includes("--failures"));
});

test("run hands off questions to scripts without reading another answer from stdin", async (t) => {
  const f = await fixture(
    t,
    'export default {kind:"code", async fn(_,ctx){return (await ctx.user.ask({mode:"confirm",question:"Ready?"})).value}}',
  );
  const location = ["--data-dir", f.dataDir];
  const args = ["run", f.directory, ...location];
  const pipe = await invoke(
    [...args, "--input-file", "-"],
    Readable.from(["{}"]),
  );
  assert.equal(pipe.code, 3);
  assert.equal(pipe.out, "");
  assert.match(pipe.err, /Ready\?/);
  assert.match(pipe.err, /intloom answer [\da-f-]{36}/);
  assert.match(pipe.err, /intloom wait [\da-f-]{36}/);
  const pending = await invoke([...args, "--json"]);
  assert.equal(pending.code, 3);
  assert.equal(pending.err, "");
  const { runId, requestId, result } = JSON.parse(pending.out);
  assert.equal(result.reason, "question");
  assert.equal(result.runId, runId);
  assert.ok(requestId);
  const wait = await invoke(["wait", runId, ...location, "--json"]);
  assert.equal(wait.code, 3);
  assert.deepEqual(JSON.parse(wait.out).result, result);
  const id = result.questions[0].questionId;
  assert.equal((await invoke(["answer", id, "--no", ...location])).code, 0);
  const finished = await invoke(["wait", runId, ...location]);
  assert.equal(finished.code, 0);
  assert.equal(finished.out, "false");
});

test("interrupting a foreground run keeps the accepted Run available without resubmitting", async (t) => {
  const f = await fixture(
    t,
    'export default {kind:"code",async fn(){await new Promise(resolve=>setTimeout(resolve,60000))}};',
  );
  const original = globalThis.fetch;
  const request = t.mock.method(
    globalThis,
    "fetch",
    async (url: Parameters<typeof original>[0], init?: RequestInit) => {
      const response = await original(url, init);
      if (new URL(response.url).pathname.endsWith("/events"))
        process.emit("SIGINT");
      return response;
    },
  );
  const output: string[] = [];
  const capture = t.mock.method(console, "log", (message: string) =>
    output.push(message),
  );
  const code = await runCommand([
    "run",
    f.directory,
    "--data-dir",
    f.dataDir,
    "--json",
  ]);
  request.mock.restore();
  capture.mock.restore();
  assert.equal(code, 130);
  assert.equal(output.length, 1);
  const { runId, requestId, error } = JSON.parse(output[0] as string);
  assert.ok(requestId);
  assert.match(error.info, /charges/);
  assert.ok(error.details.state.includes(`state ${runId}`));
  assert.ok(error.details.cancel.includes(`cancel ${runId}`));
  const client = await acquireKernel({ dataDir: f.dataDir });
  const { entries } = await client.call("runs", {});
  assert.deepEqual(
    entries.map((r) => [r.runId, r.status.kind]),
    [[runId, "open"]],
  );
});

test("a stopped Kernel returns foreground recovery details without a second submission", {
  timeout: 15000,
}, async (t) => {
  const f = await fixture(
    t,
    'export default {kind:"code",async fn(){await new Promise(resolve=>setTimeout(resolve,60000))}};',
  );
  const client = await acquireKernel({ dataDir: f.dataDir });
  const original = globalThis.fetch;
  const request = t.mock.method(
    globalThis,
    "fetch",
    async (url: Parameters<typeof original>[0], init?: RequestInit) => {
      if (url instanceof URL && url.pathname.endsWith("/events")) {
        await client.call("stop", { force: true });
        throw new TypeError("Connection closed");
      }
      return original(url, init);
    },
  );
  const output: string[] = [];
  const capture = t.mock.method(console, "log", (message: string) =>
    output.push(message),
  );
  const code = await runCommand([
    "run",
    f.directory,
    "--data-dir",
    f.dataDir,
    "--json",
  ]);
  request.mock.restore();
  capture.mock.restore();
  assert.equal(code, 1);
  assert.equal(output.length, 1);
  const { runId, requestId, error } = JSON.parse(output[0] as string);
  assert.ok(runId && requestId);
  assert.match(error.message, /Kernel is not running/);
  assert.ok(error.info.includes(`state ${runId}`));
  assert.equal(await probeKernel({ dataDir: f.dataDir }), undefined);
  const recovered = await acquireKernel({ dataDir: f.dataDir });
  const { entries } = await recovered.call("runs", {});
  assert.deepEqual(
    entries.map((r) => r.runId),
    [runId],
  );
});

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

test("loom info previews step choices, blocked settings and the matching Run command without writing them", async (t) => {
  const { directory, dataDir } = await fixture(
    t,
    `
    const reviewer = agent({instructions:"Review", modelPurpose:"reasoning",
      modelOptions:{reasoningEffort:"medium"}});
    const review=workflow({inputSchema:z.string(),outputSchema:z.string()})
      .step("check",reviewer,{modelOptions:{reasoningEffort:"high"}}).build();
    export default workflow({inputSchema:loomInputSchema,outputSchema:z.string()})
      .step("read",reviewer,{input:({prompt})=>prompt})
      .step("review",review).build();`,
    "workflow",
  );
  const client = await acquireKernel({ dataDir });
  const key = { type: "openai_compatible", instance: "local" };
  const model = { ...key, model: "demo" };
  await client.call("saveProvider", {
    ...key,
    create: true,
    config: {
      baseUrl: "http://localhost:12345/v1",
      authMethod: "none",
      models: {
        demo: {
          parameters: { reasoningEffort: { choices: ["none", "low", "high"] } },
        },
      },
    },
  });
  await client.call("setModel", {
    scope: "global",
    purpose: "reasoning",
    model: { ...model, options: { reasoningEffort: "low" } },
  });
  const info = ["loom", "info", directory, "--data-dir", dataDir];
  const flags = ["--effort", "none", "--step-effort", "review.check=@author"];
  const preview = await invoke([...info, ...flags, "--json"]);
  assert.equal(preview.code, 0, preview.out);
  const entries = JSON.parse(preview.out).result.effortPlan;
  assert.deepEqual(
    entries.map((x: { effective: unknown }) => x.effective),
    [
      { source: "run", value: "none" },
      { source: "step", value: "high" },
    ],
  );
  const human = await invoke([...info, ...flags]);
  assert.equal(human.code, 0, human.err);
  assert.match(human.out, /read.*none.*This Run/);
  assert.match(
    human.out,
    /review\.check.*high.*This step @author.*Step suggestion/,
  );
  assert.match(human.out, /--effort none --step-effort review\.check=@author/);
  const blocked = await invoke([...info, "--effort", "medium"]);
  assert.match(blocked.out, /Unsupported effort.*medium/);
  assert.doesNotMatch(blocked.out, /intloom run/);
  const mixed = await invoke([
    ...info,
    "--step-effort",
    "read=@author",
    "--step-effort",
    "review.check=@service",
  ]);
  assert.match(mixed.out, /Suggested level unsupported/);
  assert.match(mixed.out, /review\.check.*Service default.*@service/);
  assert.deepEqual(await client.call("getSettings", { scope: "global" }), {
    reasoning: { ...model, options: { reasoningEffort: "low" } },
  });
  const conflict = await invoke([
    ...info,
    "--inputs",
    "--effort",
    "low",
    "--json",
  ]);
  assert.equal(conflict.code, 2);
  assert.equal(JSON.parse(conflict.out).error.code, "USAGE_ERROR");
});

test("a Workflow uses distinct models for the three purposes", async (t) => {
  const requests = scriptedModels(t);
  const f = await fixture(
    t,
    `export default {kind:"workflow",inputSchema:loomInputSchema,outputSchema:z.string(),steps:[
      {name:"ordinary",component:{kind:"agent",instructions:"Reply briefly."}},
      ...["reasoning","coding"].map(modelPurpose=>({
        name:modelPurpose,component:{kind:"agent",instructions:"Reply briefly.",modelPurpose},
        input:{transform:()=>({prompt:"Continue."})}
      }))
    ]};`,
    "workflow",
  );
  await listenKernel({ dataDir: f.dataDir });
  const client = await acquireKernel({ dataDir: f.dataDir });
  const settings = {
    default: { id: "openai/gpt-4o-mini" },
    reasoning: { id: "openai/gpt-4.1" },
    coding: { id: "openai/gpt-4o" },
  };
  await client.call("setSettings", { scope: "global", settings });
  assert.equal(
    await f.run({
      input: '{"prompt":"Begin."}',
    }),
    0,
    f.stdout.join("\n"),
  );
  assert.deepEqual(requests, ["gpt-4o-mini", "gpt-4.1", "gpt-4o"]);
  assert.equal(f.result().value, "Selected gpt-4o");
  assert.deepEqual(
    await client.call("getSettings", { scope: "global" }),
    settings,
  );
});

test("Loom settings apply only to that binding and a default model cannot supply the reasoning purpose", async (t) => {
  const requests = scriptedModels(t);
  const f = await fixture(
    t,
    `export default {kind:"agent",instructions:"Reply briefly.",modelPurpose:"reasoning"};`,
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
    /Missing model configuration: reasoning/,
  );
  assert.deepEqual(requests, []);
  await client.call("setSettings", {
    scope: "global",
    settings: { reasoning: { id: "openai/gpt-4.1-mini" } },
  });
  const preview = await invoke([
    "config",
    "show",
    "--effective",
    "--loom",
    f.directory,
    "--data-dir",
    f.dataDir,
  ]);
  assert.match(preview.out, /reasoning/);
  f.stdout.length = 0;
  assert.equal(await f.run({ input }), 0);
  assert.equal(f.result().value, "Selected gpt-4.1-mini");
  const saved = { reasoning: { id: "openai/gpt-4o" } };
  const { loom } = await client.call("resolveLoom", { directory: f.directory });
  await client.call("setSettings", { scope: "global", settings: saved });
  f.stdout.length = 0;
  assert.equal(await f.run({ input }), 0);
  assert.equal(f.result().value, "Selected gpt-4o");
  f.stdout.length = 0;
  await client.call("setSettings", {
    scope: "loom",
    loom,
    settings: { reasoning: { id: "openai/gpt-4.1" } },
  });
  assert.equal(await f.run({ input }), 0);
  assert.equal(f.result().value, "Selected gpt-4.1");
  assert.deepEqual(requests, ["gpt-4.1-mini", "gpt-4o", "gpt-4.1"]);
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
  assert.ok(f.stderr.includes(`report · ${join(f.workDir, "first.txt")}`));
  assert.ok(f.stderr.includes(`copies · ${join(f.workDir, "first.txt")}`));
  assert.ok(f.stderr.includes(`copies · ${join(f.workDir, "second.txt")}`));
  assert.ok(f.stderr.includes(`bundle · ${join(f.workDir, "bundle")}`));
  assert.equal(
    f.stderr.some((line) => line.startsWith("Delivered ·")),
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
      `copies · ${join(partial.workDir, "available.txt")}`,
    ),
  );
  assert.equal(
    partial.stderr.some(
      (line) => line === `copies · ${join(partial.workDir, "missing.txt")}`,
    ),
    false,
  );
  assert.ok(
    partial.stderr.some((line) =>
      line.startsWith(`copies · ${join(partial.workDir, "missing.txt")} ·`),
    ),
  );
});

test("run preserves Code business objects and emits one complete JSON result with deliveries", async (t) => {
  const f = await fixture(
    t,
    `export default {kind:"code",async fn(input,ctx){ await ctx.fs.write({deliver:true,path:"answer.txt",content:input.prompt}); return {data:input.prompt,error:"ordinary business field"}; }};`,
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
  assert.deepEqual(f.stdout[0]?.split("\n"), [
    "Report available",
    "Report · Markdown",
    `${join(f.workDir, "report.md")}`,
    "Folder · External location",
    "/shared/reports",
    "Mail · Not confirmed",
  ]);
  assert.ok(!f.stderr.some((line) => line.startsWith("Delivered ·")));
});

test("a terminal Step preserves falsy JSON, nested outcomes and unrecognized display formats", async (t) => {
  const f = await fixture(
    t,
    `const record=z.strictObject({summary:z.string(),format:z.string()});
    const outputSchema=z.union([z.null(),z.boolean(),z.number(),record,z.strictObject({data:record})]);
    export default workflow({inputSchema:loomInputSchema,outputSchema})
      .step("decide",code({fn:input=>JSON.parse(input.prompt)})).build();`,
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
  const marked = join(f.root, "旅程 输入.json");
  const signed = Buffer.from(`\uFEFF${JSON.stringify({ prompt: text })}`);
  await writeFile(marked, signed);
  assert.equal(await f.run({ inputFile: marked }), 0);
  assert.equal(f.result().value, text);
  f.stdout.length = 0;
  const stdin = Readable.from([signed.subarray(0, 1), signed.subarray(1)]);
  assert.equal(await f.run({ inputFile: "-" }, { stdin }), 0);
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
    `export default workflow({inputSchema:loomInputSchema,outputSchema:z.string()})
      .map("decide",()=>"insufficient source").build();`,
    "workflow",
  );
  assert.equal(await business.run({ json: false }), 0);
  assert.deepEqual(business.stdout, ["insufficient source"]);
  assert.ok(business.stderr.includes("Status: completed"));
  const failed = await fixture(
    t,
    `export default {kind:"code",async fn(_,ctx){await ctx.fs.write({deliver:true,path:"saved.txt",content:"kept"});await ctx.fs.write({deliver:true,path:"saved.txt",content:"conflict"});}};`,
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
  const rejected = await invoke([
    "run",
    f.directory,
    "--data-dir",
    f.dataDir,
    "--input",
    '{"prompt":"hello"}',
  ]);
  assert.equal(rejected.code, 1);
  assert.equal(rejected.out, "");
  assert.match(rejected.err, /Missing model configuration\s+default/);
  assert.match(rejected.err, /intloom config show --effective --loom /);
  assert.ok(
    rejected.err.includes(
      `intloom open ${f.directory} --data-dir ${f.dataDir}`,
    ),
    rejected.err,
  );
  assert.doesNotMatch(rejected.err, /hello/);
  assert.equal(
    (await probeKernel({ dataDir: f.dataDir }))?.info.protocolVersion,
    "0.18",
  );
  assert.doesNotMatch(rejected.err, /^Run /m);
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
  assert.doesNotMatch(f.stderr.join("\n"), /Cause: \[|"invalid_type"/);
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
  assert.ok(f.stderr.includes("File operation failed"));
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
  await seal(f.directory);
  f.stdout.length = 0;
  f.stderr.length = 0;
  assert.equal(await f.run({ json: false }), 1);
  assert.ok(f.stderr.includes("Code execution failed"));
  assert.ok(!f.stderr.some((line) => line.startsWith("Cause:")));
  await writeFile(
    join(f.directory, "main.js"),
    `if(process.send)throw new Error("fixture module could not initialize"); export default {kind:"code",fn(){}};`,
  );
  await seal(f.directory);
  f.stdout.length = 0;
  f.stderr.length = 0;
  assert.equal(await f.run({ json: false }), 1);
  assert.match(f.stderr.join("\n"), /fixture module could not initialize/);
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
    const rejected = await invoke([
      "run",
      f.directory,
      "--data-dir",
      f.dataDir,
      "--env",
      "TOKEN=do-not-print",
      ...(json ? ["--json"] : []),
    ]);
    assert.equal(rejected.code, 2);
    const message = json
      ? JSON.parse(rejected.out).error.message
      : rejected.err;
    assert.match(message, /variable name/i);
    assert.doesNotMatch(rejected.out + rejected.err, /do-not-print/);
  }
});
