import assert from "node:assert/strict";
import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TextEncodingError } from "@intloom/loom-sdk/framework";
import { createBoundToolScope } from "../dist/tools/scope.js";
import { LoomError } from "../dist/index.js";

async function scope(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), "intloom-tools-"));
  const tools = createBoundToolScope({ tempDir: directory, ...options });
  t.after(async () => {
    await tools.close();
    await rm(directory, { recursive: true, force: true });
  });
  return tools;
}

test("file tools round-trip strict UTF-8 and preserve existing data on invalid writes", async (t) => {
  const tools = await scope(t);
  const path = join(tools.tempDir, "text.txt");
  const content = "\uFEFF陈🌍\r\nunchanged\n";
  await tools.fs.write({ path, content });
  assert.equal(await tools.fs.read({ path }), content);
  assert.deepEqual(await readFile(path), Buffer.from(content));
  await assert.rejects(
    tools.fs.write({ path, content: "invalid\ud800" }),
    (error) =>
      error.type === "execution" && error.cause instanceof TextEncodingError,
  );
  assert.equal(await tools.fs.read({ path }), content);
  await writeFile(path, Buffer.from([0xc3, 0x28]));
  await assert.rejects(
    tools.fs.read({ path }),
    (error) =>
      error.type === "execution" && error.cause instanceof TextEncodingError,
  );
  assert.deepEqual(await readdir(tools.tempDir), ["text.txt"]);
});

test("directory tools distinguish missing paths, links and explicit recursive deletion", async (t) => {
  const tools = await scope(t);
  const directory = join(tools.tempDir, "folder");
  await tools.fs.mkdir({ path: directory });
  await tools.fs.write({ path: join(directory, "file"), content: "data" });
  const link = join(tools.tempDir, "link");
  await symlink(directory, link, "junction");
  assert.equal((await tools.fs.stat({ path: link })).type, "symlink");
  assert.equal(
    (await tools.fs.stat({ path: link, followSymlinks: true })).type,
    "directory",
  );
  assert.deepEqual(await tools.fs.list({ path: directory }), [
    { name: "file", type: "file" },
  ]);
  assert.equal(await tools.fs.stat({ path: join(directory, "missing") }), null);
  await assert.rejects(tools.fs.remove({ path: directory }));
  await tools.fs.remove({ path: directory, recursive: true });
  await tools.fs.remove({ path: directory });
});

test("process receipts distinguish nonzero exit, failed launch, timeout and signal", async (t) => {
  const tools = await scope(t);
  const run = (code, extra = {}) =>
    tools.process.run({
      command: process.execPath,
      args: ["-e", code],
      cwd: tools.tempDir,
      ...extra,
    });
  const receipt = await run(
    "process.stdout.write(process.env.LOOM_TEST); process.stderr.write('evidence'); process.exitCode=7",
    { env: { LOOM_TEST: "陈🌍" } },
  );
  assert.equal(receipt.status, "exited");
  assert.equal(receipt.exitCode, 7);
  assert.equal(receipt.stdout, "陈🌍");
  assert.equal(receipt.stderr, "evidence");
  assert.ok(receipt.startedAt && receipt.durationMs >= 0);
  const missing = await tools.process.run({
    command: join(tools.tempDir, "missing"),
    args: [],
    cwd: tools.tempDir,
  });
  assert.equal(missing.status, "launch-failed");
  assert.equal(missing.exitCode, null);
  assert.ok(missing.error);
  const timeout = await run("setInterval(()=>{},1000)", { timeoutMs: 100 });
  assert.equal(timeout.status, "timed-out");
  const signaled = await run("process.kill(process.pid, 'SIGTERM')");
  assert.equal(signaled.status, "signaled");
  assert.equal(signaled.signal, "SIGTERM");
});

test("process output is bounded without replacement characters and validates bytes beyond the cap", async (t) => {
  const tools = await scope(t);
  const run = (code, maxOutputBytes = 5) =>
    tools.process.run({
      command: process.execPath,
      args: ["-e", code],
      cwd: tools.tempDir,
      maxOutputBytes,
    });
  const result = await run("process.stdout.write('🌍🌍tail')");
  assert.equal(result.stdout, "🌍");
  assert.equal(result.truncated, true);
  await assert.rejects(
    run("process.stdout.write(Buffer.from([65,65,65,65,65,255]))"),
    { type: "execution", message: "Process stdout is not valid UTF-8" },
  );
  await assert.rejects(run("process.stdout.write(Buffer.from([0xe2,0x82]))"), {
    type: "execution",
    message: "Process stdout is not valid UTF-8",
  });
  const split = await run(
    "process.stdout.write(Buffer.from([0xf0,0x9f]));setTimeout(()=>process.stdout.write(Buffer.from([0x8c,0x8d])),20)",
  );
  assert.equal(split.stdout, "🌍");
  assert.equal(split.truncated, false);
});

test("cancellation stops a running process before temporary cleanup and blocks new tools", {
  timeout: 10_000,
}, async (t) => {
  const tools = await scope(t);
  const temporary = await tools.fs.mkdtemp({ directory: tools.tempDir });
  const running = tools.process.run({
    command: process.execPath,
    args: [
      "-e",
      "process.on('SIGTERM',()=>{});require('node:fs').writeFileSync('ready','yes');setInterval(()=>{},1000)",
    ],
    cwd: temporary,
  });
  await Promise.all([
    assert.rejects(running, {
      type: "cancelled",
      message: "User stopped validation",
    }),
    t
      .waitFor(
        async () => {
          assert.ok(temporary);
          assert.equal(await readFile(join(temporary, "ready"), "utf8"), "yes");
        },
        { timeout: 5_000 },
      )
      .then(() => tools.cancel("User stopped validation")),
  ]);
  assert.deepEqual(await tools.close(), []);
  assert.deepEqual(await readdir(tools.tempDir), []);
  await assert.rejects(tools.fs.read({ path: temporary }), LoomError);
  await assert.rejects(
    tools.process.run({
      command: process.execPath,
      args: [],
      cwd: tools.tempDir,
    }),
    LoomError,
  );
  assert.deepEqual(await tools.close(), []);
});

test("cleanup stops managed process descendants and removes abandoned temporary directories", {
  timeout: 10_000,
}, async (t) => {
  const tools = await scope(t);
  const directory = await tools.fs.mkdtemp({ directory: tools.tempDir });
  const running = tools.process.run({
    command: process.execPath,
    args: [
      "-e",
      "require('node:child_process').spawn(process.execPath,['-e',\"process.on('SIGTERM',()=>{});require('node:fs').writeFileSync('ready',String(process.pid));setInterval(()=>{},1000)\"],{stdio:'inherit'});setInterval(()=>{},1000)",
    ],
    cwd: directory,
  });
  const rejected = assert.rejects(running, LoomError);
  const descendant = await t.waitFor(
    async () => {
      const pid = Number(await readFile(join(directory, "ready"), "utf8"));
      assert.ok(Number.isSafeInteger(pid) && pid > 0);
      return pid;
    },
    { timeout: 5_000 },
  );
  assert.deepEqual(await tools.close(), []);
  await rejected;
  assert.deepEqual(await readdir(tools.tempDir), []);
  await t.waitFor(
    () => {
      assert.throws(() => process.kill(descendant, 0), { code: "ESRCH" });
      return true;
    },
    { timeout: 5_000 },
  );
});

test("temporary cleanup records removal failures", {
  skip: process.getuid?.() === 0,
}, async (t) => {
  const tools = await scope(t);
  t.after(() => chmod(tools.tempDir, 0o700).catch(() => {}));
  await tools.fs.mkdtemp({ directory: tools.tempDir });
  await chmod(tools.tempDir, 0o500);
  const failures = await tools.close();
  assert.equal(failures.length, 1);
  await chmod(tools.tempDir, 0o700);
});

test("ordinary business errors do not change managed tool state", async (t) => {
  const tools = await scope(t);
  await tools.fs.write({
    path: join(tools.tempDir, "evidence.json"),
    content: '{"passed":false}',
  });
  const primary = new Error("Evidence did not pass");
  const child = async () => {
    throw primary;
  };
  await assert.rejects(child(), (error) => error === primary);
  assert.equal(
    await tools.fs.read({ path: join(tools.tempDir, "evidence.json") }),
    '{"passed":false}',
  );
  assert.equal(tools.signal.aborted, false);
  const parent = async () => {
    try {
      await child();
    } catch (error) {
      if (error === primary) return "handled";
      throw error;
    }
  };
  assert.equal(await parent(), "handled");
});

test("interaction retries and deferrals retain identity and draft without resolving ask", async (t) => {
  const tools = await scope(t);
  let preceding = 0;
  let following = 0;
  const business = async () => {
    preceding++;
    const answer = await tools.user.ask({
      question: "Your name?",
      context: "At least two characters",
      mode: "text",
      schema: { type: "string", minLength: 2 },
      allowDefer: true,
    });
    following++;
    return answer;
  };
  const waiting = business();
  const id = tools.interactions.list()[0].questionId;
  const invalid = await tools.interactions.submit(id, {
    status: "answered",
    value: "a",
  });
  assert.equal(invalid.status, "pending");
  assert.ok(invalid.question.issues.length);
  const deferred = await tools.interactions.submit(id, { status: "deferred" });
  assert.equal(deferred.question.status, "deferred");
  assert.equal(deferred.question.draft, "a");
  await Promise.resolve();
  assert.equal(preceding, 1);
  assert.equal(following, 0);
  assert.equal(tools.interactions.list()[0].questionId, id);
  assert.deepEqual(
    await tools.interactions.submit(id, { status: "answered", value: "Ada" }),
    { status: "accepted" },
  );
  assert.deepEqual(await waiting, { status: "answered", value: "Ada" });
  assert.equal(following, 1);
  assert.deepEqual(tools.interactions.list(), []);
});

test("choices, custom feedback, skip, false confirmation and cancellation have distinct semantics", async (t) => {
  const tools = await scope(t);
  const options = [{ value: "yes", label: "Yes" }];
  const single = tools.user.ask({
    question: "Choose",
    mode: "single",
    options,
  });
  let id = tools.interactions.list()[0].questionId;
  for (const value of [
    { kind: "option", value: "unknown" },
    { kind: "custom", text: "other" },
  ])
    assert.equal(
      (await tools.interactions.submit(id, { status: "answered", value }))
        .status,
      "pending",
    );
  await assert.rejects(tools.interactions.submit(id, { status: "skipped" }));
  await assert.rejects(tools.interactions.submit(id, { status: "deferred" }));
  await tools.interactions.submit(id, {
    status: "answered",
    value: { kind: "option", value: "yes" },
  });
  assert.deepEqual((await single).value, { kind: "option", value: "yes" });
  const multiple = tools.user.ask({
    question: "Choose",
    mode: "multiple",
    options,
    allowCustom: true,
  });
  id = tools.interactions.list()[0].questionId;
  const values = [
    { kind: "option", value: "yes" },
    { kind: "custom", text: "other" },
  ];
  assert.equal(
    (
      await tools.interactions.submit(id, {
        status: "answered",
        value: [values[0], values[0]],
      })
    ).status,
    "pending",
  );
  await tools.interactions.submit(id, { status: "answered", value: values });
  assert.deepEqual((await multiple).value, values);
  const confirmation = tools.user.ask({ question: "Agree?", mode: "confirm" });
  await tools.interactions.submit(tools.interactions.list()[0].questionId, {
    status: "answered",
    value: false,
  });
  assert.deepEqual(await confirmation, { status: "answered", value: false });
  assert.equal(tools.signal.aborted, false);
  const skip = tools.user.ask({
    question: "Optional",
    mode: "text",
    allowSkip: true,
    schema: { type: "string", minLength: 100 },
  });
  await tools.interactions.submit(tools.interactions.list()[0].questionId, {
    status: "skipped",
  });
  assert.deepEqual(await skip, { status: "skipped" });
  const cancelled = tools.user.ask({ question: "Waiting", mode: "confirm" });
  tools.cancel();
  await assert.rejects(cancelled, { type: "cancelled" });
  assert.deepEqual(tools.interactions.list(), []);
});
