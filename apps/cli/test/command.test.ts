import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { commandNames, route } from "../src/route.ts";

const id = "481422f2-8099-4444-85b0-eb5ac8abfc4a";
test("one executable routes by syntax before inspecting any target", () => {
  for (const name of commandNames)
    assert.equal(route([name], true).mode, "command");
  assert.deepEqual(route([], true), { mode: "workspace", options: {} });
  assert.deepEqual(route([], false), { mode: "command", args: ["--help"] });
  for (const target of ["./runs", "./a b", "@example/demo", "projects/demo"]) {
    assert.deepEqual(route([target], true), {
      mode: "workspace",
      options: { target },
    });
    assert.equal(route([target], false).mode, "usage");
  }
  assert.deepEqual(route(["open", "runs", "--data-dir", "demo"], true), {
    mode: "workspace",
    options: { target: "runs", dataDir: resolve("demo") },
  });
  assert.deepEqual(route(["--data-dir=demo", "--", "--json"], true), {
    mode: "workspace",
    options: { target: "--json", dataDir: resolve("demo") },
  });
  assert.deepEqual(route([id], true), {
    mode: "workspace",
    options: { runId: id },
  });
  assert.deepEqual(route(["open", id], false), { mode: "follow", runId: id });
  for (const args of [
    ["open", "--help"],
    ["open", "-h"],
    ["help", "open"],
  ])
    assert.deepEqual(route(args, true), { mode: "command", args: ["--help"] });
  for (const args of [
    ["./runs", "--json"],
    ["run", "--help"],
    ["-V"],
    ["help", "answer"],
    [id, "--json=true"],
  ])
    assert.equal(route(args, true).mode, "command");
  for (const args of [
    ["--data-dir"],
    ["one", "two"],
    ["open", "--data-dir="],
    ["open", id, "./dist"],
    ["--data-dir", "a", "--data-dir", "a"],
  ])
    assert.equal(route(args, true).mode, "usage");
});

test("workspace receipt recovery keeps the launcher and quoted data directory", () => {
  const workspace = new URL("../dist/operations/workspace.js", import.meta.url);
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {SubmissionUnknownError} from ${JSON.stringify(workspace.href)};
       console.log(new SubmissionUnknownError('${id}', '/data dir').lookup);`,
    ],
    {
      env: { ...process.env, INTLOOM_CLI_NAME: "intloom-dev" },
      encoding: "utf8",
    },
  );
  assert.equal(child.status, 0, child.stderr);
  assert.equal(
    child.stdout.trim(),
    `intloom-dev receipt ${id} --data-dir '/data dir'`,
  );
});

test("help and version never load Kernel, Compiler, prompts or the renderer", () => {
  const cli = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  const hook =
    'import {registerHooks} from "node:module";registerHooks({resolve(name,ctx,next){if(/^@(intloom|opentui|clack)\\//.test(name)||name==="react"||name==="node:ffi") throw Error("Unexpected import "+name);return next(name,ctx)}})';
  for (const args of [
    [],
    ["--help"],
    ["help", "open"],
    ["help", "run"],
    ["help", "provider", "add"],
    ["config", "model", "--help"],
    ["loom", "build", "--help"],
    ["loom", "inspect", "--help"],
    ["-h"],
    ["--version"],
    ["-V"],
  ]) {
    const child = spawnSync(
      process.execPath,
      [
        `--import=data:text/javascript,${encodeURIComponent(hook)}`,
        cli,
        ...args,
      ],
      { encoding: "utf8", timeout: 5000 },
    );
    assert.equal(child.status, 0, child.stderr);
    assert.ok(child.stdout.trim());
    assert.ok(!child.stdout.includes("\x1b"));
  }
});
