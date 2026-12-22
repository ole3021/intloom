import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { npm } from "../npm.mjs";
import { built, jsonFile } from "./consumer.mjs";

function publishedCli({ scratch, env }, version) {
  const tools = join(scratch, `previous-${version}`);
  mkdirSync(tools);
  jsonFile(join(tools, "package.json"), { private: true, type: "module" });
  // A cached registry response can predate the release we are upgrading from.
  npm(tools, env, [
    "install",
    "--engine-strict",
    "--prefer-offline=false",
    `@intloom/cli@${version}`,
  ]);
  return { tools, previous: join(tools, "node_modules/.bin/intloom") };
}

export async function verifyWorkflowUpgrade(t, installation) {
  const { tools, previous } = publishedCli(installation, "0.7.1");
  const { args, call } = installation.instance(t, "upgrade-workflow");
  const execute = (words) =>
    JSON.parse(
      execFileSync(previous, words, {
        cwd: tools,
        encoding: "utf8",
        env: installation.env,
        timeout: 30000,
      }),
    );
  const old = (...words) => execute(args(words));
  const source = join(tools, "upgrade");
  execute(["dev", "init", source, "--json"]);
  writeFileSync(
    join(source, "main.ts"),
    `
    import {code,workflow} from "@intloom/loom-sdk";
    export default workflow()
      .step("begin",{exec:code({fn:(_,c)=>c.kernel.version})})
      .step("finish",{exec:code({async fn(input:{data:string},c){
        if(!await c.storage.get("seen")){
          await c.storage.set("seen",true);
          await c.user.ask({mode:"confirm",question:"Ready?"});
        }
        return [input.data,c.kernel.version];
      }})}).build();`,
  );
  const { artifact } = execute(["dev", "build", source, "--json"]).result
    .loomJson;
  assert.equal(artifact.formatVersion, 2);
  assert.equal(old("kernel", "start").result.protocolVersion, "0.15");
  const { runId } = old("run", join(source, "dist"));
  await t.waitFor(
    () => assert.ok(old("state", runId).result.snapshot.state.questions.length),
    { timeout: 20000 },
  );
  rmSync(source, { recursive: true });
  const plan = call(["kernel", "upgrade", "--plan"]).result.plan;
  assert.equal(plan.fromVersion, "0.7.1");
  assert.equal(plan.runs[0].action, "pause");
  assert.equal(plan.runs[0].step, "finish");
  assert.equal(
    call(["wait", runId], 1).error.details.reason,
    "kernel-upgrade-required",
  );
  const next = call(["kernel", "upgrade", "--confirm"]).result;
  assert.equal(next.protocolVersion, "0.16");
  assert.deepEqual(next.upgrade.resumed, [runId]);
  const { outcome } = call(["wait", runId, "--timeout", "20"]).result;
  assert.deepEqual(outcome.value, ["0.7.1", next.kernelVersion]);
  assert.equal(outcome.buildId, artifact.buildId);
  assert.equal(
    call(["runs", "--entry", "main"]).result.entries[0].runId,
    runId,
  );
  assert.equal(call(["state", runId]).result.snapshot.state.entryId, undefined);
  const steps = call(["history", runId]).result.entries.filter(
    (row) => row.type === "step" && row.action === "committed",
  );
  assert.deepEqual(
    steps.map((row) => row.name),
    ["begin", "finish"],
  );
}

export async function verifyUpgrade(t, installation) {
  const { author, env, runtime, cli } = installation;
  const { previous } = publishedCli(installation, "0.6.1");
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
  assert.equal(upgraded.protocolVersion, "0.16");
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
    assert.equal(next.protocolVersion, "0.16");
    assert.equal(next.controlVersion, 1);
    assert.equal(
      call(["kernel", "upgrade", "--plan"]).result.status,
      "current",
    );
    const history = call(["history", runId]).result.entries;
    assert.deepEqual(
      call(["runs", "--entry", "main"]).result.entries.map((row) => row.runId),
      [runId],
    );
    assert.deepEqual(call(["runs", "--entry", "other"]).result.entries, []);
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
