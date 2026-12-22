import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { npm } from "../npm.mjs";
import { jsonFile } from "./consumer.mjs";

export async function verifyIsolation(t, { scratch, env, json, instance }) {
  const cwd = join(scratch, "previous");
  mkdirSync(cwd);
  jsonFile(join(cwd, "package.json"), { private: true, type: "module" });
  npm(cwd, env, ["install", "--engine-strict", "@intloom/cli@0.7.1"]);
  const previous = join(cwd, "node_modules/.bin/intloom");
  const dataDir = join(cwd, "data");
  const args = (...words) => [...words, "--data-dir", dataDir, "--json"];
  const execute = (words) =>
    JSON.parse(
      execFileSync(previous, words, {
        cwd,
        env,
        encoding: "utf8",
        timeout: 30000,
      }),
    );
  const old = (...words) => execute(args(...words));
  const source = join(cwd, "workflow");
  execute(["dev", "init", source, "--json"]);
  writeFileSync(
    join(source, "main.ts"),
    `
    import {code,workflow} from "@intloom/loom-sdk";
    export default workflow().step("begin",{exec:code({async fn(_,c){
      await c.storage.set("saved","from 0.7",{scope:"loom"});
      await c.user.ask({mode:"confirm",question:"Ready?"});
      return (await c.storage.get("saved",{scope:"loom"})) ?? null;
    }})}).build();
  `,
  );
  const { outputDir } = execute(["dev", "build", source, "--json"]).result;
  const oldHost = old("kernel", "start").result;
  try {
    const { runId } = old("run", outputDir);
    let question;
    await t.waitFor(
      () => {
        question = old("state", runId).result.snapshot.state.questions[0];
        assert.ok(question);
      },
      { timeout: 20000 },
    );
    assert.ok(json(args("kernel", "upgrade", "--confirm"), 1).error);
    assert.equal(old("kernel", "status").result.instanceId, oldHost.instanceId);
    old("answer", question.questionId, "--yes");
    await t.waitFor(
      () => assert.ok(old("state", runId).result.snapshot.state.resultReady),
      { timeout: 20000 },
    );
    assert.equal(old("result", runId).result.outcome.value, "from 0.7");
  } finally {
    old("kernel", "stop", "--force");
  }
  const database = join(dataDir, "system.sqlite");
  const original = readFileSync(database);
  assert.match(
    JSON.stringify(json(args("kernel", "start"), 1)),
    /database schema version/,
  );
  assert.deepEqual(readFileSync(database), original);
  const { call } = instance(t, "fresh");
  const info = call(["kernel", "start"]).result;
  assert.equal(info.protocolVersion, "0.18");
  assert.deepEqual(info.supportedLoomProtocols, ["0.8"]);
  assert.ok(call(["run", outputDir], 1).error);
  assert.deepEqual(call(["runs"]).result.entries, []);
}
