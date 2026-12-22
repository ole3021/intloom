import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { registeredCommands, runCommand } from "../../src/command/app.ts";
import { command as english } from "../../src/i18n/en/command.ts";
import { command as chinese } from "../../src/i18n/zh-CN/command.ts";
import { commandNames } from "../../src/route.ts";

const commands = [
  "init",
  "project init",
  "project add",
  "project remove",
  "project list",
  "project status",
  "dev init",
  "dev inspect",
  "dev build",
  "loom list",
  "loom info",
  "loom install",
  "loom versions",
  "loom use",
  "loom remove",
  "loom migrate",
  "loom upgrade",
  "run",
  "receipt",
  "runs",
  "state",
  "answer",
  "wait",
  "result",
  "history",
  "cancel",
  "pause",
  "abandon",
  "resume",
  "config show",
  "config model",
  "config inherit",
  "config set",
  "provider catalog",
  "provider list",
  "provider show",
  "provider models",
  "provider add",
  "provider update",
  "provider remove",
  "provider login",
  "provider logout",
  "kernel status",
  "kernel start",
  "kernel stop",
  "kernel restart",
  "kernel upgrade",
];

test("routing and contextual help cover all commands in the active locale", async (t) => {
  assert.deepEqual([...registeredCommands].sort(), [...commandNames].sort());
  assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort());
  for (const text of [english, chinese]) {
    const overview = text.overview({ name: "intloom-dev" });
    assert.ok(overview.includes("intloom-dev open"));
    assert.match(text.modelPurpose, /default.*reasoning.*coding/);
    assert.doesNotMatch(text.modelPurpose, /reasoning_|thinking/);
    for (const command of commands)
      assert.ok(overview.includes(command), command);
  }
  let output = "";
  t.mock.method(process.stdout, "write", (chunk: string) => {
    output += chunk;
    return true;
  });
  for (const command of commands) {
    const args = command.split(" ");
    output = "";
    assert.equal(await runCommand(["help", ...args]), 0);
    assert.ok(output.includes(command), output);
    assert.ok(output.includes("--json"), output);
    const help = output;
    output = "";
    assert.equal(await runCommand([...args, "--help"]), 0);
    assert.equal(output, help);
  }
});

function invoke(lang: "en" | "zh-CN", ...args: string[]) {
  return spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../../src/bin.ts", import.meta.url)), ...args],
    {
      encoding: "utf8",
      timeout: 10000,
      env: {
        PATH: process.env.PATH,
        INTLOOM_CLI_LANG: lang,
        INTLOOM_CLI_NAME: "intloom-dev",
      },
    },
  );
}

test("human diagnostics are localized, JSON receipts stay in English and exclude raw input", () => {
  const id = randomUUID();
  for (const args of [
    ["dev", "inspect", "--entry", "private-input"],
    ["answer", id, "--choice", "private-input", "--skip"],
    ["history", id, "--entry", "private-input"],
    ["wait", id, "--timeout", "private-input"],
    ["wait", id, "--timeout", "2147484"],
    ["wait", id, "--timeout", "0"],
    ["runs", "--entry", "private-input"],
    ["run", "./dist", "--input", "private-input"],
    ["run", "./dist", "--request-id", "private-input"],
    ["run", "./dist", "--effort", "@private-input"],
    ["run", "./dist", "--step-effort", "private-input"],
    [
      "run",
      "./dist",
      "--step-effort",
      "private-input=low",
      "--step-effort",
      "private-input=high",
    ],
    ["resume", id, "--clear-effort", "--step-effort", "private-input=low"],
    ["abandon", id],
    ["kernel", "upgrade", "--plan", "--confirm"],
    ["kernel", "upgrade", "--wait", "--confirm"],
    [
      "config",
      "model",
      "coding",
      "team",
      "work",
      "private-input",
      "--effort",
      "@invalid",
    ],
    ["receipt", "private-input"],
    ["runs", "--status", "private-input"],
    ["resume", id, "--env", "MISSING_KEY"],
    ["provider", "login", "openai_api_key", "a", "--api-key", "private-input"],
    ["provider", "update", "openai_api_key", "a", "--id", "private-input"],
    [
      "provider",
      "add",
      "openai_compatible",
      "--base-url",
      "https://private-input@localhost/v1",
    ],
    [
      "provider",
      "add",
      "openai_api_key",
      "--model",
      "private-input",
      "--all-models",
    ],
    ["config", "inherit", "private-input"],
    [
      "config",
      "model",
      "default",
      "type",
      "a",
      "private-input",
      "--loom",
      ".",
      "--project",
      ".",
    ],
  ]) {
    const receipt = (lang: "en" | "zh-CN") => {
      const child = invoke(lang, ...args, "--json");
      assert.equal(child.status, 2, child.stderr);
      assert.equal(child.stderr, "");
      assert.doesNotMatch(child.stdout, /private-input|\p{Script=Han}/u);
      assert.ok(!child.stdout.includes("\x1b"));
      assert.match(child.stdout, /^\{.*\}\n$/);
      const parsed = JSON.parse(child.stdout);
      assert.equal(parsed.command, args[0] === "dev" ? "dev inspect" : args[0]);
      assert.ok(["USAGE_ERROR", "INPUT_ERROR"].includes(parsed.error.code));
      return parsed;
    };
    assert.deepEqual(receipt("en"), receipt("zh-CN"));
  }
  for (const lang of ["en", "zh-CN"] as const) {
    const child = invoke(lang, "run", "demo", "--model", "private-input");
    assert.equal(child.status, 2);
    assert.equal(child.stdout, "");
    assert.match(child.stderr, /intloom-dev run --help/);
    assert.doesNotMatch(child.stderr, /private-input/);
    assert.ok(!child.stderr.includes("\x1b"));
    assert.match(child.stderr, lang === "en" ? /Usage/ : /用法/);
  }
});

function kernelCommand(
  client: string,
  args: string[],
  options: { input?: string; terminal?: boolean; lang?: string } = {},
) {
  const cli = fileURLToPath(new URL("../../src/bin.ts", import.meta.url));
  const hook = `
    import { registerHooks } from "node:module";
    if (${!!options.terminal}) {
      for (const stream of [process.stdin, process.stdout, process.stderr])
        Object.defineProperty(stream, "isTTY", { value: true });
    }
    registerHooks({ resolve(name, context, next) {
      if (name === "@intloom/kernel/client")
        return { shortCircuit: true, url: "data:text/javascript,${encodeURIComponent(client)}" };
      return next(name, context);
    } });`;
  const result = spawnSync(
    process.execPath,
    [`--import=data:text/javascript,${encodeURIComponent(hook)}`, cli, ...args],
    {
      encoding: "utf8",
      input: options.input ?? "",
      timeout: 10000,
      env: {
        TERM: "xterm",
        NO_COLOR: "1",
        INTLOOM_CLI_LANG: options.lang ?? "en",
      },
    },
  );
  assert.ifError(result.error);
  return result;
}

test("run lets admission refresh an account model required only by a different entry", () => {
  const client = `
    export const acquireKernel = () => ({
      call(operation, {entryId, requestId}) {
        if (entryId !== "read") throw Error("Unexpected entry");
        if (operation === "loadLoom") return {
          loom: {name: "notes", version: "1.0.0", source: "local-build"},
          entries: [{entryId}, {entryId: "query", requiredModels: ["reasoning"]}],
          entryId, entryKind: "code", input: {}, workDir: {source: "run"},
          missingModels: ["reasoning"],
          effectiveModels: {
            reasoning: {source: "global", issue: "Model is not available", catalogStatus: "stale"}
          }
        };
        if (operation === "startRun") return {runId: "accepted-run", requestId};
        throw Error("Unexpected operation");
      }
    });`;
  const result = kernelCommand(client, [
    "run",
    "./dist",
    "--entry",
    "read",
    "--input",
    "{}",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /accepted-run/);
});

test("API key login delegates a pipe intact and never echoes the key in help or errors", () => {
  const input = randomUUID();
  // Replace only the client boundary. An independent process must still be
  // able to consume all of stdin, without touching a system credential store.
  const client = `
    import { spawnSync } from "node:child_process";
    export const acquireKernel = () => ({ call: () => [{ authMethod: "api_key", catalogSource: "shared" }] });
    export function authorizeProvider(options) {
      const expected = { type: "openai_api_key", instance: "work", action: "login", stdin: true };
      if (JSON.stringify(options) !== JSON.stringify(expected)) throw Error("Unexpected arguments");
      const child = spawnSync(process.execPath, ["-e",
        "if (require('node:fs').readFileSync(0).length !== 36) process.exit(1)"],
        { stdio: ["inherit", "ignore", "ignore"] });
      if (child.status !== 0) throw Error("Incomplete input");
    }`;
  function login(...args: string[]) {
    const result = kernelCommand(
      client,
      ["provider", "login", "openai_api_key", "work", ...args],
      { input },
    );
    assert.equal((result.stdout + result.stderr).includes(input), false);
    return result;
  }
  const ok = login("--stdin", "--json");
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(ok.stderr, "");
  assert.equal(JSON.parse(ok.stdout).result.status, "authorized");
  const missing = login("--json");
  assert.equal(missing.status, 2);
  assert.match(JSON.parse(missing.stdout).error.message, /--stdin/);
  assert.equal(login("--stdin", input).status, 2);
  assert.equal(login("--api-key", input, "--help").status, 0);
});

test("account discovery distinguishes an empty catalog from unloaded, stale and failed reads", () => {
  const client = `
    export function acquireKernel() {
      return { call(operation, { type, instance }) {
        if (operation !== "listProviders") throw Error("Unexpected operation");
        const cached = instance === "stale" ? [{ id: "cached-model" }] : [];
        return [{
          type, instance, config: {}, status: "authorized", authMethod: "chatgpt_oauth",
          catalogSource: "account", catalogStatus: instance,
          catalogError: ["error", "stale"].includes(instance) ? "Offline" : undefined,
          models: cached, candidates: cached,
        }];
      }};
    }`;
  for (const state of ["not_loaded", "synced", "stale", "error"]) {
    const refresh = state !== "not_loaded";
    const args = [
      "provider",
      "models",
      "openai_subscription",
      state,
      ...(refresh ? ["--refresh"] : []),
    ];
    const failed = state === "error" || state === "stale";
    const receipt = kernelCommand(client, [...args, "--json"]);
    assert.equal(receipt.status, failed ? 1 : 0, receipt.stdout);
    assert.equal(receipt.stderr, "");
    const { result } = JSON.parse(receipt.stdout);
    assert.equal(result.catalogSource, "account");
    assert.equal(result.catalogStatus, state);
    assert.equal(result.catalogError, failed ? "Offline" : undefined);
    assert.deepEqual(
      result.models,
      state === "stale" ? [{ id: "cached-model" }] : [],
    );
    const text = kernelCommand(client, args, { lang: "zh-CN" });
    const message = failed ? text.stderr : text.stdout;
    assert.ok(
      message.includes(
        chinese.catalogStatus[state as keyof typeof chinese.catalogStatus],
      ),
      message,
    );
    if (state === "synced") assert.match(message, /已启用模型\s+0/);
    if (state === "stale") assert.match(message, /cached-model/);
    if (state !== "synced") assert.match(message, /--refresh/);
  }
  const offline = kernelCommand(client, [
    "provider",
    "show",
    "openai_subscription",
    "stale",
    "--json",
  ]);
  assert.equal(offline.status, 0);
  assert.equal(JSON.parse(offline.stdout).result.catalogStatus, "stale");
});

test("subscription login refreshes once and preserves a successful login if the catalog fails", () => {
  const client = `
    let authorized = false, updates = 0;
    export function authorizeProvider() { authorized = true }
    export function acquireKernel() {
      return { call(operation, { type, instance, refresh }) {
        if (operation !== "listProviders" || refresh !== authorized)
          throw Error("Unexpected operation");
        if (refresh && ++updates > 1) throw Error("Repeated refresh");
        if (refresh && instance === "disconnected") throw Error("private-input");
        return [{
          type, instance, authMethod: "chatgpt_oauth", catalogSource: "account",
          catalogStatus: refresh ? instance : "not_loaded",
          catalogError: refresh && instance === "error" ? "Offline" : undefined,
          models: [{ id: "visible" }],
        }];
      }};
    }`;
  const args = ["provider", "login", "openai_subscription"];
  for (const instance of ["synced", "error", "disconnected"]) {
    const result = kernelCommand(client, [...args, instance], {
      terminal: true,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Authorized/);
    assert.doesNotMatch(result.stdout + result.stderr, /private-input/);
    if (instance === "synced")
      assert.match(result.stdout, /Synced.*Enabled models\s+1/);
    else assert.match(result.stdout, /--refresh/);
    if (instance === "error") assert.match(result.stdout, /Offline/);
  }
  for (const flags of [[], ["--stdin"], ["--json"]]) {
    const rejected = kernelCommand(client, [...args, "synced", ...flags], {
      terminal: flags.includes("--json"),
    });
    assert.equal(rejected.status, 2);
  }
});
