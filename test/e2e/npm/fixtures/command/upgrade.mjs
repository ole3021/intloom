import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { npm } from "../npm.mjs";
import { built, jsonFile } from "./consumer.mjs";

export async function verifyUpgrade(t, installation) {
  const { scratch, author, env, runtime, cli } = installation;
  const tools = join(scratch, "previous");
  mkdirSync(tools);
  jsonFile(join(tools, "package.json"), { private: true });
  npm(tools, env, ["install", "--engine-strict", "@intloom/cli@0.6.1"]);
  const previous = join(tools, "node_modules/.bin/intloom");
  const run = built(
    author,
    "legacy-questions",
    "code",
    `export default {
    kind:"code", async fn(input,c) {
      const count=(await c.store.get("count") ?? 0)+1;
      await c.store.set("count",count);
      if(input.prompt==="ask") await c.user.ask({mode:"confirm",question:"Ready?"});
      return count;
    }
  }`,
  );
  const options = { cwd: runtime, env, encoding: "utf8", timeout: 30000 };
  const idle = installation.instance(t, "legacy-idle");
  const started = JSON.parse(
    execFileSync(previous, idle.args(["kernel", "start"]), options),
  ).result;
  assert.equal(started.protocolVersion, "0.13");
  assert.deepEqual(
    idle.call(["kernel", "upgrade", "--plan"]).result.plan.runs,
    [],
  );
  assert.deepEqual(idle.call(["runs"]).result.entries, []);
  const upgraded = idle.call(["kernel", "status"]).result;
  assert.equal(upgraded.protocolVersion, "0.15");
  assert.notEqual(upgraded.instanceId, started.instanceId);
  idle.call(["kernel", "stop"]);
  for (const strategy of ["wait", "confirm"]) {
    const { call, args, outcome, submit, dataDir } = installation.instance(
      t,
      `legacy-${strategy}`,
    );
    const old = (...words) =>
      JSON.parse(execFileSync(previous, args(words), options));
    const initial = old("kernel", "start").result;
    assert.equal(initial.protocolVersion, "0.13");
    assert.equal(initial.kernelVersion, "0.6.1");
    const { runId } = old("run", run, "--prompt", "ask");
    let question;
    await t.waitFor(
      () => {
        question = old("state", runId).result.snapshot.state.questions[0];
        assert.ok(question);
      },
      { timeout: 15000 },
    );
    const status = call(["kernel", "status"]).result;
    assert.equal(status.instanceId, initial.instanceId);
    const { plan } = call(["kernel", "upgrade", "--plan"]).result;
    assert.equal(plan.legacy, true);
    assert.equal(plan.fromVersion, initial.kernelVersion);
    assert.deepEqual(plan.runs, [
      { name: "legacy-questions", runId, kind: "code", action: "terminate" },
    ]);
    for (const command of [
      ["runs"],
      ["kernel", "start"],
      ["kernel", "upgrade"],
      ["kernel", "restart", "--force"],
    ]) {
      const { error } = call(command, 1);
      assert.equal(error.details.reason, "kernel-upgrade-required");
      assert.deepEqual(error.details.plan, plan);
      assert.ok(error.info.includes("kernel upgrade --plan"));
    }
    const blocked = installation.raw([
      "kernel",
      "upgrade",
      "--data-dir",
      dataDir,
    ]);
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /终止/);
    assert.ok(blocked.stderr.includes(runId));
    assert.equal(old("kernel", "status").result.instanceId, initial.instanceId);
    let next;
    if (strategy === "wait") {
      const pending = promisify(execFile)(
        cli,
        args(["kernel", "upgrade", "--wait"]),
        options,
      );
      const ready = old("state", runId).result.snapshot.state;
      assert.equal(ready.questions[0].questionId, question.questionId);
      assert.equal(
        old("answer", question.questionId, "--yes").result.status,
        "accepted",
      );
      next = JSON.parse((await pending).stdout).result;
      assert.equal(outcome(runId).value, 1);
    } else {
      next = call(["kernel", "upgrade", "--confirm"]).result;
      assert.equal(outcome(runId, 1).status.reason, "cancelled");
    }
    assert.notEqual(next.instanceId, initial.instanceId);
    assert.equal(next.protocolVersion, "0.15");
    assert.equal(next.controlVersion, 1);
    assert.equal(
      call(["kernel", "upgrade", "--plan"]).result.status,
      "current",
    );
    const history = call(["history", runId]).result.entries;
    assert.ok(
      history.some(
        (entry) =>
          entry.type === "question" && entry.questionId === question.questionId,
      ),
    );
    assert.equal(history.at(-1).type, "finished");
    const oldStop = spawnSync(
      previous,
      args(["kernel", "stop", "--force"]),
      options,
    );
    assert.equal(oldStop.status, 1);
    assert.equal(call(["kernel", "status"]).result.instanceId, next.instanceId);
    assert.equal(outcome(submit(run, "--prompt", "read")).value, 2);
    call(["kernel", "stop"]);
    assert.equal(
      call(["state", runId]).result.snapshot.state.status.kind,
      "ended",
    );
    assert.deepEqual(call(["history", runId]).result.entries, history);
    call(["kernel", "stop"]);
  }
}
