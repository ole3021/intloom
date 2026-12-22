import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import {
  acquireKernel,
  connectKernel,
  observeRun,
} from "@intloom/kernel/client";
import { fixture, prepared } from "./fixtures/data.mjs";

test("observation survives a lost snapshot, a broken stream and failed handshakes without replaying writes", async (t) => {
  let host;
  t.after(() => host?.call("stop", { force: true }));
  const { root, dataDir } = await fixture(t);
  const directory = await prepared(root);
  await writeFile(
    join(directory, "main.js"),
    `export default {kind:"code",async fn(_,c) {
    return (await c.user.ask({mode:"confirm",question:"Finish?",allowDefer:true})).value;
  }};`,
  );
  await seal(directory);
  host = await acquireKernel({ dataDir });
  const { loom } = await host.call("resolveLoom", { directory });
  const run = await host.call("startRun", { loom, input: {} });
  const question = await t.waitFor(
    async () => {
      const [pending] = (await host.call("state", run)).snapshot.state
        .questions;
      assert.ok(pending);
      return pending;
    },
    { timeout: 10000 },
  );

  const paths = [];
  const cursors = [];
  let unavailable = 0;
  let dropSnapshot = true;
  let stream;
  const relay = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    paths.push(url.pathname);
    if (url.pathname === "/service") {
      if (unavailable > 0) {
        unavailable--;
        if (unavailable) req.socket.destroy();
        else res.writeHead(503).end();
      } else
        res.end(JSON.stringify({ ...host.info, port: relay.address().port }));
      return;
    }
    if (dropSnapshot && url.pathname.endsWith("/state")) {
      dropSnapshot = false;
      unavailable = 2;
      req.socket.destroy();
      return;
    }
    if (url.pathname.endsWith("/events")) {
      cursors.push(url.searchParams.get("cursor"));
      stream = res;
    }
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: host.info.port,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (incoming) => {
        res.writeHead(incoming.statusCode, incoming.headers);
        res.flushHeaders();
        incoming.pipe(res);
      },
    );
    res.on("close", () => upstream.destroy());
    upstream.on("error", () => res.destroy());
    req.pipe(upstream);
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  t.after(() => {
    relay.closeAllConnections();
    relay.close();
  });
  const reconnect = () => connectKernel(relay.address().port);
  let disconnects = 0;
  const observer = observeRun(await reconnect(), run.runId, {
    signal: AbortSignal.timeout(15000),
    reconnect,
    onDisconnect: () => {
      disconnects++;
    },
  });
  const start = (await observer.next()).value;
  assert.equal(start.state.questions[0].status, "pending");
  await host.call("answer", {
    questionId: question.questionId,
    answer: { status: "deferred" },
  });
  let deferred = start;
  while (deferred.state.questions[0].status !== "deferred")
    deferred = (await observer.next()).value;
  assert.notEqual(deferred.cursor, start.cursor);
  unavailable = 2;
  stream.destroy();
  await host.call("answer", {
    questionId: question.questionId,
    answer: { status: "answered", value: true },
  });
  let terminal;
  for await (const snapshot of observer) terminal = snapshot;
  assert.deepEqual(terminal, (await host.call("state", run)).snapshot);
  assert.equal((await host.call("result", run)).outcome.value, true);
  assert.equal(disconnects, 2);
  assert.deepEqual(cursors, [start.cursor, deferred.cursor]);
  assert.equal(paths.filter((p) => p === "/service").length, 7);
  assert.deepEqual(
    paths.filter((p) => p !== "/service"),
    ["/v0.18/state", "/v0.18/state", "/v0.18/events", "/v0.18/events"],
  );
});

test("an observer rediscovering the same directory after a restart follows the original Run", async (t) => {
  let host;
  t.after(() => host?.call("stop", { force: true }));
  const { root, dataDir } = await fixture(t);
  const directory = await prepared(root);
  await writeFile(
    join(directory, "main.js"),
    `export default {kind:"code",async fn(_,c) {
    return (await c.user.ask({mode:"confirm",question:"Wait?"})).value;
  }};`,
  );
  await seal(directory);
  host = await acquireKernel({ dataDir });
  const { loom } = await host.call("resolveLoom", { directory });
  const run = await host.call("startRun", { loom, input: {} });
  const observer = observeRun(host, run.runId, {
    signal: AbortSignal.timeout(10000),
  });
  assert.equal((await observer.next()).value.state.status.kind, "open");
  const previous = host.info.instanceId;
  await host.call("stop", { force: true });
  host = await acquireKernel({ dataDir });
  assert.notEqual(host.info.instanceId, previous);
  let terminal;
  for await (const state of observer) terminal = state;
  assert.deepEqual(terminal, (await host.call("state", run)).snapshot);
  assert.equal(terminal.state.status.reason, "cancelled");
  assert.equal((await host.call("runs", {})).entries.length, 1);
});
