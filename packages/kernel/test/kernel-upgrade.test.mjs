import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  chmod,
  cp,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { inc } from "semver";
import {
  acquireKernel,
  discoverKernel,
  kernelImpact,
  observeRun,
  probeKernel,
  requestKernelStop,
} from "@intloom/kernel/client";
import { kernelControlVersion } from "@intloom/kernel/protocol";
import { kernelRoot } from "../dist/service/release.js";
import { npmLoom, writeJson } from "./fixtures/npm.mjs";

async function fixture(t) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-upgrade-")),
  );
  const dataDir = join(root, "data");
  const next = join(root, "next");
  t.after(async () => {
    try {
      const current = await discoverKernel({ dataDir });
      if (current) await requestKernelStop(current, true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  await cp(join(kernelRoot, "dist"), join(next, "dist"), { recursive: true });
  await symlink(
    join(kernelRoot, "node_modules"),
    join(next, "node_modules"),
    "dir",
  );
  const pkg = JSON.parse(
    await readFile(join(kernelRoot, "package.json"), "utf8"),
  );
  const nextVersion = inc(pkg.version, "patch");
  await writeJson(join(next, "package.json"), { ...pkg, version: nextVersion });
  const protocol = join(next, "dist/protocol/service.js");
  await writeFile(
    protocol,
    (await readFile(protocol, "utf8")).replace('"0.18"', '"0.19"'),
  );
  const candidate = await import(
    pathToFileURL(join(next, "dist/client/index.js"))
  );
  const old = await acquireKernel({ dataDir });
  const workflow = await npmLoom(root, {
    name: "@fixture/workflow",
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:z.strictObject({}),outputSchema:z.array(z.string()),steps:[
      {name:"committed",component:{kind:"code",fn(_,c){return c.kernel.version}}},
      {name:"approve",component:{kind:"code",async fn(input,c){
        if(!await c.storage.get("started")){
          await c.storage.set("started",true);
          await c.user.ask({mode:"confirm",question:"Ready?"});
        }
        return [input,c.kernel.version,process.argv[1]];
      }}}
    ]}`,
  });
  const code = await npmLoom(root, {
    name: "@fixture/code",
    source: `export default {kind:"code",async fn(_,c){
    await c.user.ask({mode:"confirm",question:"Ready?"});
  }}`,
  });
  async function start(directory = workflow, options = {}) {
    const { loom } = await old.call("resolveLoom", { directory });
    const { runId } = await old.call("startRun", {
      loom,
      input: {},
      ...options,
    });
    for await (const { state } of observeRun(old, runId, {
      signal: AbortSignal.timeout(15000),
    })) {
      if (state.questions.length) return { runId };
      assert.notEqual(state.status.kind, "ended", JSON.stringify(state));
    }
    throw new Error("Run did not ask a question");
  }
  return {
    root,
    dataDir,
    old,
    workflow,
    code,
    next,
    nextVersion,
    candidate,
    start,
  };
}

async function result(client, { runId }) {
  for await (const { state } of observeRun(client, runId, {
    signal: AbortSignal.timeout(15000),
  }))
    if (state.status.kind === "ended")
      return (await client.call("result", { runId })).outcome;
  throw new Error("Run did not finish");
}

test("one reviewed handoff pauses active Workflows, cancels standalone Runs, and preserves other pauses and history across protocols", {
  timeout: 60000,
}, async (t) => {
  const { dataDir, old, workflow, code, next, nextVersion, candidate, start } =
    await fixture(t);
  const paused = await start();
  await old.call("pause", paused);
  const active = await start();
  const env = await start(workflow, { env: { PRIVATE: "not-persisted" } });
  const standalone = await start(code);
  const options = { dataDir };
  assert.equal(old.info.controlVersion, kernelControlVersion);
  const plan = await candidate.planKernelUpgrade(old.info);
  assert.deepEqual(
    plan.runs.map(({ runId, action, step }) => [runId, action, step]),
    [
      [active.runId, "pause", "approve"],
      [env.runId, "pause", "approve"],
      [standalone.runId, "terminate", undefined],
    ],
  );
  assert.equal(plan.runs[1].needsEnvironment, true);
  assert.ok(!JSON.stringify(plan).includes("PRIVATE"));
  await assert.rejects(candidate.acquireKernel(options), (error) => {
    assert.ok(error instanceof candidate.KernelUpgradeRequiredError);
    assert.deepEqual(error.plan, plan);
    return true;
  });
  assert.equal((await discoverKernel(options)).instanceId, old.info.instanceId);
  const path = `http://127.0.0.1:${old.info.port}/control/v1/upgrade`;
  const unbound = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(unbound.status, 412);
  await unbound.body.cancel();
  assert.deepEqual(await requestKernelStop(old.info, false), {
    status: "confirmation-required",
  });
  const changed = await start();
  const stale = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "if-match": `"${old.info.instanceId}"`,
    },
    body: JSON.stringify({
      upgradeId: randomUUID(),
      target: {
        kernelVersion: nextVersion,
        runtimeId: old.info.runtimeId,
        buildId: old.info.buildId,
      },
      approved: plan.runs,
    }),
  });
  assert.equal(
    (await stale.json()).error.details.reason,
    "upgrade-plan-changed",
  );
  await old.call("cancel", changed);
  assert.equal((await result(old, changed)).status.reason, "cancelled");
  await rm(workflow, { recursive: true });
  let prompts = 0;
  const current = await candidate.acquireKernel({
    ...options,
    confirmUpgrade: (proposed) => {
      prompts++;
      assert.deepEqual(proposed, plan);
      return true;
    },
  });
  assert.equal(prompts, 1);
  const { upgrade, runtimeId, protocolVersion } = current.info;
  assert.equal(protocolVersion, "0.19");
  assert.notEqual(runtimeId, old.info.runtimeId);
  assert.deepEqual(upgrade.resumed, [active.runId]);
  assert.equal(upgrade.paused[0].runId, env.runId);
  assert.match(upgrade.paused[0].message, /environment variables/);
  assert.deepEqual((await current.call("state", env)).snapshot.state.pause, {
    type: "upgrade",
    upgradeId: upgrade.upgradeId,
  });
  assert.deepEqual((await current.call("state", paused)).snapshot.state.pause, {
    type: "user",
  });
  assert.equal((await result(current, standalone)).status.reason, "cancelled");
  const entry = join(
    dataDir,
    "runtimes",
    runtimeId,
    "kernel/dist/executions/process/runner.js",
  );
  assert.deepEqual((await result(current, active)).value, [
    old.info.kernelVersion,
    nextVersion,
    entry,
  ]);
  const history = (await current.call("history", active)).entries;
  assert.equal(history.filter((e) => e.action === "committed").length, 2);
  assert.equal(
    history.filter((e) => e.name === "approve" && e.action === "started")
      .length,
    2,
  );
  assert.ok(
    history.some(
      (e) => e.phase === "paused" && e.pause?.upgradeId === upgrade.upgradeId,
    ),
  );
  await assert.rejects(probeKernel(options), /protocol 0.19/);
  await assert.rejects(acquireKernel(options), /protocol 0.19/);
  assert.equal(
    (await discoverKernel(options)).instanceId,
    current.info.instanceId,
  );
  assert.deepEqual(await kernelImpact(current.info), { runs: [], busy: false });
  await requestKernelStop(current.info, false);
  await assert.rejects(
    acquireKernel(options),
    (error) => error.details?.reason === "kernel-downgrade",
  );
  const restarted = await candidate.acquireKernel(options);
  assert.equal(restarted.info.upgrade, undefined);
  assert.equal(restarted.info.runtimeId, runtimeId);
  assert.equal(
    (await restarted.call("state", env)).snapshot.state.phase,
    "paused",
  );
  await rm(next, { recursive: true });
  await restarted.call("resume", { ...env, env: { PRIVATE: "replacement" } });
  assert.deepEqual((await result(restarted, env)).value, [
    old.info.kernelVersion,
    nextVersion,
    entry,
  ]);
  await restarted.call("cancel", paused);
  assert.equal((await result(restarted, paused)).status.reason, "cancelled");
});

test("a failed activation restarts the pinned previous runtime and continues only the Workflows paused for this upgrade", {
  timeout: 60000,
}, async (t) => {
  const { dataDir, candidate, start, old, nextVersion } = await fixture(t);
  const run = await start();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec(`CREATE TRIGGER block_release BEFORE UPDATE OF release ON runtime_release
      WHEN json_extract(NEW.release,'$.kernelVersion')='${nextVersion}' BEGIN SELECT RAISE(ABORT,'disk fault'); END`);
    await assert.rejects(
      candidate.acquireKernel({ dataDir, confirmUpgrade: () => true }),
      (e) => e.details?.reason === "upgrade-rolled-back",
    );
    const restored = await probeKernel({ dataDir });
    assert.notEqual(old.info.instanceId, restored.info.instanceId);
    assert.equal(restored.info.runtimeId, old.info.runtimeId);
    assert.deepEqual(restored.info.upgrade.resumed, [run.runId]);
    assert.deepEqual((await result(restored, run)).value.slice(0, 2), [
      old.info.kernelVersion,
      old.info.kernelVersion,
    ]);
    assert.equal(
      db.prepare("SELECT handoff FROM runtime_release").get().handoff,
      null,
    );
    db.exec("DROP TRIGGER block_release");
    const upgraded = await candidate.acquireKernel({ dataDir });
    assert.equal(upgraded.info.kernelVersion, nextVersion);
  } finally {
    db.close();
  }
});

test("invalid candidates leave the running Kernel untouched and a changed pinned runtime is never started", {
  timeout: 60000,
}, async (t) => {
  const { dataDir, next, candidate, old } = await fixture(t);
  await writeFile(
    join(next, "dist/service/daemon.js"),
    'throw Error("broken distribution");',
  );
  await assert.rejects(
    candidate.acquireKernel({ dataDir }),
    /exited during startup/,
  );
  assert.equal(
    (await probeKernel({ dataDir })).info.instanceId,
    old.info.instanceId,
  );
  await requestKernelStop(old.info, false);
  const file = join(
    dataDir,
    "runtimes",
    old.info.runtimeId,
    "kernel/dist/service/daemon.js",
  );
  await chmod(file, 0o644);
  await writeFile(file, "throw Error('changed');");
  await assert.rejects(
    acquireKernel({ dataDir }),
    (e) => e.details?.reason === "changed-runtime",
  );
  assert.equal(await discoverKernel({ dataDir }), undefined);
});

test("an approved handoff survives the initiating client exiting after stop", {
  timeout: 60000,
}, async (t) => {
  const { dataDir, next, candidate, old, start } = await fixture(t);
  const run = await start();
  const { kernelBuild } = await import(
    pathToFileURL(join(next, "dist/service/release.js"))
  );
  const { prepareRuntime } = await import(
    pathToFileURL(join(next, "dist/client/runtime.js"))
  );
  const { handoff } = await import(
    pathToFileURL(join(next, "dist/client/control.js"))
  );
  const release = await prepareRuntime(dataDir, kernelBuild());
  await handoff(old.info, release, await candidate.planKernelUpgrade(old.info));
  assert.equal(await discoverKernel({ dataDir }), undefined);
  await assert.rejects(
    acquireKernel({ dataDir }),
    (e) => e.details?.reason === "kernel-downgrade",
  );
  const current = await candidate.acquireKernel({ dataDir });
  assert.deepEqual(current.info.upgrade.resumed, [run.runId]);
  assert.equal((await result(current, run)).status.reason, "completed");
  await requestKernelStop(current.info, false);
  const again = await candidate.acquireKernel({ dataDir });
  assert.equal(again.info.upgrade, undefined);
  assert.equal(
    (await again.call("state", run)).snapshot.state.executions.length,
    3,
  );
});

test("waiting for active work does not stop admission or terminate a Run", {
  timeout: 60000,
}, async (t) => {
  const { dataDir, old, code, candidate, start } = await fixture(t);
  const run = await start(code);
  const { promise, resolve } = Promise.withResolvers();
  const ready = candidate.acquireKernel({
    dataDir,
    confirmUpgrade: () => {
      resolve();
      return "wait";
    },
  });
  await promise;
  const { questions } = (await old.call("state", run)).snapshot.state;
  assert.equal((await discoverKernel({ dataDir })).accepting, true);
  await old.call("answer", {
    questionId: questions[0].questionId,
    answer: { status: "answered", value: true },
  });
  const current = await ready;
  assert.equal((await result(current, run)).status.reason, "completed");
  assert.deepEqual(current.info.upgrade.resumed, []);
});
