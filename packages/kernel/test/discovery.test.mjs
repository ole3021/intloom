import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireKernel, probeKernel } from "@intloom/kernel/client";
import { LoomError } from "@intloom/kernel/protocol";
import { openDataResources } from "../dist/data.js";
import { startServer } from "../dist/diagnostics.js";
import { fixture } from "./fixtures/data.mjs";

function busyAt(stage) {
  return (error) => {
    assert.ok(error instanceof LoomError);
    assert.equal(error.type, "internal");
    const { elapsedMs, ...details } = error.details;
    assert.ok(Number.isFinite(elapsedMs) && elapsedMs >= 0);
    assert.deepEqual(details, {
      stage,
      sqliteCode: "SQLITE_BUSY",
      attempts: 1,
    });
    return true;
  };
}

test("a published endpoint is verified over HTTP without reading a locked database", async (t) => {
  const { dataDir } = await fixture(t);
  const hint = join(dataDir, "runtime.json");
  const client = await acquireKernel({ dataDir });
  const lookup = { runId: randomUUID() };
  try {
    const db = new DatabaseSync(join(dataDir, "system.sqlite"), {
      timeout: 5000,
    });
    try {
      db.exec("BEGIN EXCLUSIVE");
      const { record } = db.prepare("SELECT record FROM runtime_owner").get();
      const { instanceId, port } = client.info;
      assert.deepEqual(JSON.parse(await readFile(hint, "utf8")), {
        instanceId,
        pid: JSON.parse(record).pid,
        port,
      });
      assert.equal((await stat(hint)).mode & 0o077, 0);
      const prepare = t.mock.method(DatabaseSync.prototype, "prepare");
      const fetch = t.mock.method(globalThis, "fetch");
      assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
      assert.equal(prepare.mock.callCount(), 0);
      assert.equal(fetch.mock.callCount(), 1);
      const request = new Request(...fetch.mock.calls[0].arguments);
      assert.equal(request.method, "GET");
      assert.equal(request.url, `http://127.0.0.1:${port}/service`);
      await assert.rejects(client.call("state", lookup), busyAt("operation"));
      assert.equal(fetch.mock.callCount(), 2);
    } finally {
      db.close();
    }
    assert.deepEqual(await client.call("state", lookup), {
      status: "not-found",
    });
    assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
  } finally {
    await client.call("stop", { force: true });
  }
  await assert.rejects(access(hint), { code: "ENOENT" });
  assert.equal(await probeKernel({ dataDir }), undefined);
});

test("a slow live endpoint retries only readiness and never falls through to SQLite", async (t) => {
  const { dataDir } = await fixture(t);
  const client = await acquireKernel({ dataDir });
  const original = globalThis.fetch;
  const prepare = t.mock.method(DatabaseSync.prototype, "prepare");
  const slow = async () => {
    throw new DOMException("Slow readiness", "TimeoutError");
  };
  const fetch = t.mock.method(globalThis, "fetch", slow);
  try {
    fetch.mock.mockImplementationOnce(original, 1);
    assert.deepEqual((await acquireKernel({ dataDir })).info, client.info);
    assert.equal(fetch.mock.callCount(), 2);
    await assert.rejects(acquireKernel({ dataDir }), { name: "TimeoutError" });
    assert.equal(fetch.mock.callCount(), 5);
    assert.equal(prepare.mock.callCount(), 0);
    for (const call of fetch.mock.calls) {
      const request = new Request(...call.arguments);
      assert.equal(request.method, "GET");
      assert.equal(new URL(request.url).pathname, "/service");
    }
  } finally {
    fetch.mock.restore();
    await client.call("stop", { force: true });
  }
});

test("a readable database with a competing writer reports a startup lock and recovers", async (t) => {
  const { dataDir } = await fixture(t);
  const { data } = await openDataResources({ dataDir });
  await data.close();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec("BEGIN IMMEDIATE");
    assert.equal(await probeKernel({ dataDir }), undefined);
    await assert.rejects(acquireKernel({ dataDir }), busyAt("startup"));
  } finally {
    db.close();
  }
  const client = await acquireKernel({ dataDir });
  try {
    assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
  } finally {
    await client.call("stop", { force: true });
  }
});

test("missing, malformed, stale and foreign hints fall back to the directory owner", async (t) => {
  const { root, dataDir } = await fixture(t);
  const hint = join(dataDir, "runtime.json");
  const client = await acquireKernel({ dataDir });
  let foreign;
  try {
    const original = JSON.parse(await readFile(hint, "utf8"));
    await rm(hint);
    assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
    for (const invalid of [
      "{",
      "{}",
      JSON.stringify({ ...original, port: 0 }),
    ]) {
      await writeFile(hint, invalid);
      assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
    }

    // The directory and port still match. A different instance ID must force discovery.
    await writeFile(
      hint,
      JSON.stringify({ ...original, instanceId: randomUUID() }),
    );
    const prepare = t.mock.method(DatabaseSync.prototype, "prepare");
    assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
    assert.ok(prepare.mock.callCount() > 0);

    const otherDir = join(root, "other");
    const other = await acquireKernel({ dataDir: otherDir });
    try {
      foreign = JSON.parse(
        await readFile(join(otherDir, "runtime.json"), "utf8"),
      );
      await writeFile(hint, JSON.stringify(foreign));
      assert.deepEqual((await acquireKernel({ dataDir })).info, client.info);
    } finally {
      await other.call("stop", { force: true });
    }
    await writeFile(hint, JSON.stringify({ ...foreign, pid: process.pid }));
    assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
  } finally {
    await client.call("stop", { force: true });
  }
  assert.equal(
    JSON.parse(await readFile(hint, "utf8")).instanceId,
    foreign.instanceId,
  );
});

test("failed endpoint publication leaves no temporary file and keeps SQLite discovery available", async (t) => {
  const { dataDir } = await fixture(t);
  const hint = join(dataDir, "runtime.json");
  await mkdir(hint, { recursive: true });
  const client = await acquireKernel({ dataDir });
  try {
    assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
    assert.ok((await stat(hint)).isDirectory());
    assert.ok(!(await readdir(dataDir)).some((file) => file.endsWith(".tmp")));
  } finally {
    await client.call("stop", { force: true });
  }
});

test("a live hint from another directory cannot bypass an embedded owner", async (t) => {
  const { root, dataDir } = await fixture(t);
  const embedded = await startServer({ dataDir });
  try {
    const hint = join(dataDir, "runtime.json");
    await assert.rejects(access(hint), { code: "ENOENT" });
    const otherDir = join(root, "other");
    const other = await acquireKernel({ dataDir: otherDir });
    try {
      await writeFile(hint, await readFile(join(otherDir, "runtime.json")));
      await assert.rejects(
        acquireKernel({ dataDir }),
        /owns this dataDir without an HTTP endpoint/,
      );
    } finally {
      await other.call("stop", { force: true });
    }
  } finally {
    await embedded.stop();
  }
});

test("SQLite fallback yields, supports cancellation and never starts another host on a busy database", {
  timeout: 30_000,
}, async (t) => {
  const { dataDir } = await fixture(t);
  const client = await acquireKernel({ dataDir });
  try {
    const hint = join(dataDir, "runtime.json");
    await rm(hint);
    const spawn = t.mock.method(ChildProcess.prototype, "spawn", () =>
      assert.fail("Unexpected process launch during discovery"),
    );
    const db = new DatabaseSync(join(dataDir, "system.sqlite"));
    try {
      db.exec("BEGIN EXCLUSIVE");
      let ticks = 0;
      const pulse = setInterval(() => ticks++, 50);
      const release = setTimeout(() => {
        clearInterval(pulse);
        db.exec("ROLLBACK");
      }, 1200);
      try {
        assert.deepEqual((await probeKernel({ dataDir })).info, client.info);
        assert.ok(
          ticks >= 3,
          "Discovery blocked the event loop during the lock",
        );
      } finally {
        clearInterval(pulse);
        clearTimeout(release);
      }

      await rm(hint, { force: true });
      db.exec("BEGIN EXCLUSIVE");
      const controller = new AbortController();
      const cancel = setTimeout(() => controller.abort(), 150);
      try {
        await assert.rejects(acquireKernel({ dataDir }, controller.signal), {
          name: "AbortError",
        });
      } finally {
        clearTimeout(cancel);
      }
      await assert.rejects(acquireKernel({ dataDir }), (error) => {
        assert.match(error.message, /busy/i);
        assert.equal(error.details.stage, "discovery");
        assert.equal(error.details.sqliteCode, "SQLITE_BUSY");
        assert.ok(error.details.attempts > 1);
        assert.ok(error.details.waitedMs > 0);
        return true;
      });
      assert.equal(spawn.mock.callCount(), 0);
    } finally {
      db.close();
    }
    assert.deepEqual((await acquireKernel({ dataDir })).info, client.info);
  } finally {
    await client.call("stop", { force: true });
  }
});
