import { downgradeToV13 } from "./fixtures/legacy-data.mjs";
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireKernel } from "@intloom/kernel/client";
import { runProcessTracking } from "../dist/runs/processes.js";
import { fixture } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

const blockTerminalCommit = `CREATE TRIGGER hold_terminal BEFORE UPDATE ON runs
  WHEN NEW.phase='finished' BEGIN SELECT RAISE(FAIL,'terminal commit held'); END`;

test("the HTTP host settles a committed last Step and an accepted cancellation without the package", async (t) => {
  const { kernel, start, dataDir, directory } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"review",exec:{kind:"code",async fn(_,c){
      return (await c.user.ask({mode:"text",question:"Review?"})).value;
    }}}]};`,
  });
  const success = await start();
  const cancelled = await start();
  const question = await interaction(kernel, success.runId);
  await interaction(kernel, cancelled.runId);
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec(blockTerminalCommit);
    const held = Promise.all(
      [success, cancelled].map(({ runId }) =>
        assert.rejects(kernel.waitRun(runId), /terminal commit held/),
      ),
    );
    await kernel.submitAnswer(question.data.questionId, {
      status: "answered",
      value: "recorded",
    });
    await kernel.cancelRun(cancelled.runId, "Review withdrawn");
    await held;
    await kernel.stop();
    db.exec("DROP TRIGGER hold_terminal");
  } finally {
    db.close();
  }
  await rename(directory, `${directory}-absent`);
  const service = await acquireKernel({ dataDir });
  try {
    assert.equal(
      (await service.call("result", { runId: success.runId })).outcome.value,
      "recorded",
    );
    const { outcome } = await service.call("result", {
      runId: cancelled.runId,
    });
    assert.equal(outcome.status.reason, "cancelled");
    assert.equal(outcome.error.message, "Review withdrawn");
    for (const { runId } of [success, cancelled]) {
      const request = { runId };
      await assert.rejects(
        service.call("resume", request),
        /no failed Workflow Step/,
      );
      const { entries } = await service.call("history", request);
      assert.equal(
        entries.filter((e) => e.type === "step" && e.action === "started")
          .length,
        1,
      );
      assert.equal(entries.filter((e) => e.type === "finished").length, 1);
    }
  } finally {
    await service.call("stop", { force: false });
  }
});

test("upgrading an unfinished v11 Workflow with an empty PID list supplies no stop proof", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"draft",exec:{kind:"code",fn(){throw Error("unfinished");}}}]};`,
  });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  let request;
  try {
    db.exec(blockTerminalCommit);
    request = { runId: (await start()).runId };
    await assert.rejects(kernel.waitRun(request.runId), /terminal commit held/);
    assert.deepEqual((await kernel.getRun(request.runId)).processes, []);
    await kernel.stop();
    downgradeToV13(db);
    db.exec(
      "DROP TRIGGER hold_terminal; ALTER TABLE runs DROP COLUMN process_tracking; PRAGMA user_version=11",
    );
  } finally {
    db.close();
  }
  for (let startup = 0; startup < 2; startup++) {
    const service = await acquireKernel({ dataDir });
    try {
      const { snapshot } = await service.call("state", request);
      assert.ok(snapshot.state.interruption);
      const { entries } = await service.call("history", request);
      assert.equal(entries.filter((e) => e.type === "interrupted").length, 1);
      await assert.rejects(service.call("resume", request), {
        type: "execution",
        message: /cannot verify/,
        details: request,
      });
      await assert.rejects(
        service.call("resume", { ...request, processesStopped: true }),
        /Invalid Kernel request/,
      );
      assert.deepEqual(
        (await service.call("state", request)).snapshot,
        snapshot,
      );
      assert.deepEqual(
        (await service.call("history", request)).entries,
        entries,
      );
      assert.deepEqual(await service.call("result", request), {
        status: "not-ready",
      });
    } finally {
      await service.call("stop", { force: false });
    }
  }
});

for (const kind of ["execution", "command"]) {
  test(`host exit between ${kind} spawn and PID registration leaves the Run interrupted`, {
    timeout: 20_000,
  }, async (t) => {
    const { kernel, dataDir, root, loom, directory } = await runtimeFixture(t, {
      entryKind: "workflow",
      source: `export default {kind:"workflow",steps:[{name:"run",exec:{kind:"code",async fn(_,c){
        await c.process.run({command:process.execPath,args:["-e","process.exit(0)"],cwd:c.workDir});
      }}}]};`,
    });
    await kernel.stop();
    const hook = join(root, "crash-after-spawn.cjs");
    const marker = join(root, "spawned.pid");
    await writeFile(
      hook,
      `const children = require("node:child_process");
      const original = children.spawn;
      children.spawn = function(file,args,options) {
        const child = original(file,args,options);
        const selected = ${kind === "execution" ? `args[0].endsWith("/runner.js") && options.cwd !== ${JSON.stringify(directory)}` : `args[1] === "process.exit(0)"`};
        if (selected) {
          require("node:fs").writeFileSync(${JSON.stringify(marker)},String(child.pid));
          process.exit(86);
        }
        return child;
      };
      require("node:module").syncBuiltinESMExports();`,
    );
    const host = fork(
      new URL("./fixtures/runtime.mjs", import.meta.url),
      ["host", dataDir, JSON.stringify(loom)],
      {
        execArgv: ["--require", hook],
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      },
    );
    t.after(() => host.kill("SIGKILL"));
    assert.deepEqual(await once(host, "exit"), [86, null]);
    const pid = Number(await readFile(marker, "utf8"));
    await t.waitFor(
      () => assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }),
      { timeout: 5000 },
    );
    const db = new DatabaseSync(join(dataDir, "system.sqlite"), {
      readOnly: true,
    });
    let runId;
    try {
      const row = db.prepare("SELECT run_id,process_tracking FROM runs").get();
      runId = row.run_id;
      assert.deepEqual(
        Object.values(JSON.parse(row.process_tracking)).filter(
          (p) => p.kind === kind,
        ),
        [{ kind }],
      );
    } finally {
      db.close();
    }
    const service = await acquireKernel({ dataDir });
    try {
      const { snapshot } = await service.call("state", { runId });
      assert.ok(snapshot.state.interruption);
      assert.deepEqual(await service.call("result", { runId }), {
        status: "not-ready",
      });
      await assert.rejects(service.call("resume", { runId }));
      assert.deepEqual(
        (await service.call("state", { runId })).snapshot,
        snapshot,
      );
    } finally {
      await service.call("stop", { force: false });
    }
  });
}

test("closing a command leader retains its live group in the stop evidence", {
  timeout: 15_000,
}, async (t) => {
  const { root } = await fixture(t);
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE runs(run_id TEXT PRIMARY KEY,process_tracking TEXT); INSERT INTO runs VALUES ('R','{}')",
  );
  const tracking = runProcessTracking(db);
  const launch = tracking.reserve("R", "command");
  const release = join(root, "release-group");
  const member = `const timer=setInterval(()=>{if(require("node:fs").existsSync(${JSON.stringify(release)})) clearInterval(timer);},20);setTimeout(()=>process.exit(1),10000).unref();`;
  const leader = spawn(
    process.execPath,
    [
      "-e",
      `require("node:child_process").spawn(process.execPath,["-e",${JSON.stringify(member)}],{stdio:"ignore"}).unref();`,
    ],
    { detached: true, stdio: "ignore" },
  );
  try {
    launch.started(leader.pid);
    assert.deepEqual(await once(leader, "close"), [0, null]);
    launch.closed(leader.pid);
    assert.throws(() => process.kill(leader.pid, 0), { code: "ESRCH" });
    assert.equal(tracking.status("R"), "present");
  } finally {
    await writeFile(release, "");
  }
  await t.waitFor(() => assert.equal(tracking.status("R"), "stopped"), {
    timeout: 5000,
  });
});
