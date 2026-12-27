// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { sealFixture } from "../artifact.mjs";
import { archiveDependencies, root } from "../framework-archives.mjs";
import { npm } from "../npm.mjs";
import { pollTimeouts } from "../poll.mjs";

export const jsonFile = (path, value) =>
  writeFileSync(path, JSON.stringify(value));
export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
export function consumer(t) {
  const scratch = realpathSync(
    mkdtempSync(join(tmpdir(), "intloom-consumer-")),
  );
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const tools = join(scratch, "tools");
  const author = join(scratch, "author");
  const runtime = join(scratch, "consumer");
  const home = join(scratch, "home");
  for (const dir of [tools, author, runtime, home]) mkdirSync(dir);
  const env = {
    INTLOOM_CLI_LANG: "zh-CN",
    PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
    HOME: home,
    TMPDIR: tmpdir(),
    LANG: "en_US.UTF-8",
    npm_config_cache: process.env.npm_config_cache ?? join(homedir(), ".npm"),
    npm_config_prefix: join(scratch, "prefix"),
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_update_notifier: "false",
    npm_config_prefer_offline: "true",
  };
  const { dependencies } = archiveDependencies(scratch);
  // Command tests exercise the current CLI even when the launcher pins an older release.
  const archives = Object.entries(dependencies)
    .filter(([name]) => name !== "intloom")
    .map(([, file]) => file.slice("file:".length));
  const sdkArchive = archives.find((file) =>
    basename(file).startsWith("intloom-loom-sdk-"),
  );
  assert.ok(sdkArchive);
  jsonFile(join(tools, "package.json"), { private: true, type: "module" });
  npm(tools, env, ["install", "--engine-strict", ...archives]);
  const cli = join(tools, "node_modules/.bin/intloom");
  assert.ok(realpathSync(cli).startsWith(tools));
  const spec = readJson(join(tools, "node_modules/@intloom/cli/package.json"));
  assert.doesNotMatch(
    JSON.stringify(spec.dependencies),
    /link:|workspace:|file:/,
  );
  assert.ok(existsSync(join(tools, "node_modules/@intloom/cli")));
  const example = readJson(join(root, "examples/trip-planner/package.json"));
  jsonFile(join(author, "package.json"), { private: true, type: "module" });
  npm(author, env, [
    "install",
    sdkArchive,
    `zod@${readJson(join(tools, "node_modules/@intloom/loom-sdk/package.json")).dependencies.zod}`,
    `@types/node@${example.devDependencies["@types/node"]}`,
  ]);
  function raw(
    args,
    { cwd = runtime, input, env: extra = {}, timeout = 30_000 } = {},
  ) {
    const proc = spawnSync(cli, args, {
      cwd,
      env: { ...env, ...extra },
      encoding: "utf8",
      input,
      timeout,
    });
    assert.ifError(proc.error);
    assert.equal(proc.signal, null, proc.stderr);
    return proc;
  }
  function json(args, code = 0, options) {
    const p = raw(args, options);
    assert.equal(p.status, code, `${args[0]}: ${p.stdout}${p.stderr}`);
    return JSON.parse(p.stdout);
  }
  function instance(t, label, extra = {}) {
    const dataDir = join(scratch, `data-${label}`);
    const args = (words) => [...words, "--data-dir", dataDir, "--json"];
    const call = (words, code = 0, options = {}) =>
      json(args(words), code, {
        ...options,
        env: { ...extra, ...options.env },
      });
    t.after(() => call(["kernel", "stop", "--force"]));
    const submit = (target, ...opts) => {
      const receipt = call(["run", target, "--detach", ...opts]);
      assert.deepEqual(Object.keys(receipt).sort(), [
        "command",
        "entryId",
        "requestId",
        "runId",
      ]);
      return receipt.runId;
    };
    function outcome(id, code = 0) {
      for (const timeout of pollTimeouts(25_000)) {
        const p = raw(args(["result", id]), { env: extra, timeout });
        const read = JSON.parse(p.stdout);
        // A failed Run and a CLI failure both exit 1. Keep the diagnostic
        // without dumping the business result, its input or arbitrary details.
        if (read.error) {
          const { code, type, message, details } = read.error;
          const diagnostic = [
            code,
            type,
            details?.stage,
            details?.sqliteCode,
            message,
          ].filter(Boolean);
          assert.fail(
            `result ${id} (exit ${p.status}) ${diagnostic.join(" · ")}`,
          );
        }
        if (p.status === 3) {
          assert.deepEqual(read, {
            command: "result",
            result: { status: "not-ready" },
          });
          continue;
        }
        assert.equal(read.result?.status, "ready", `result ${id}`);
        assert.equal(read.result.outcome?.runId, id);
        assert.equal(
          p.status,
          code,
          `result ${id} · ${read.result.outcome.status.reason}`,
        );
        return read.result.outcome;
      }
      assert.fail(`No final outcome for ${id}`);
    }
    function question(id) {
      for (const timeout of pollTimeouts(15_000)) {
        const { state } = call(["state", id], 0, { timeout }).result.snapshot;
        if (state.questions.length) return state.questions[0].questionId;
        assert.notEqual(state.status.kind, "ended", JSON.stringify(state));
      }
      assert.fail(`No pending question for ${id}`);
    }
    return { args, dataDir, call, submit, outcome, question };
  }
  return {
    cli,
    tools,
    author,
    runtime,
    scratch,
    env,
    sdkArchive,
    raw,
    json,
    instance,
  };
}

export function built(
  parent,
  name,
  kind,
  source,
  fields = {},
  version = "1.0.0",
) {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true });
  const pkg = { name, version };
  jsonFile(join(dir, "package.json"), {
    ...pkg,
    type: "module",
    loom: "./loom.json",
    dependencies: Object.fromEntries(
      ["@intloom/loom-sdk", "zod"]
        .filter(
          (id) => source.includes(`"${id}"`) || source.includes(`'${id}'`),
        )
        .map((id) => [
          id,
          readJson(join(parent, "node_modules", id, "package.json")).version,
        ]),
    ),
  });
  jsonFile(join(dir, "loom.json"), {
    loomProtocol: "0.8",
    name,
    package: pkg,
    entry: { module: "main.js", export: "default", kind },
    ...fields,
  });
  writeFileSync(join(dir, "main.js"), source);
  sealFixture(dirname(parent), dir);
  return dir;
}
