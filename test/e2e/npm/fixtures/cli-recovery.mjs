import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export async function verifyCliRecovery(t, { cli, scratch, dataDir, env }) {
  const directory = join(scratch, "recovery-workflow");
  const workDir = join(scratch, "recovery-work");
  mkdirSync(directory);
  mkdirSync(workDir);
  const pkg = { name: "@fixture/recovery", version: "1.0.0" };
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({ ...pkg, type: "module", loom: "./loom.json" }),
  );
  writeFileSync(
    join(directory, "loom.json"),
    JSON.stringify({
      schemaVersion: "0.6",
      name: "Recovery",
      package: pkg,
      entry: { kind: "workflow", module: "main.js", export: "default" },
      skills: [],
      resources: [],
    }),
  );
  writeFileSync(
    join(directory, "main.js"),
    `export default {kind:"workflow",steps:[
      {name:"prepare",exec:{kind:"code",fn:()=>"committed input"}},
      {name:"deliver",exec:{kind:"code",async fn(input,c){
        if (!await c.storage.get("attempted")) {
          await c.storage.set("attempted",true);
          await c.fs.save({path:"receipt.txt",content:input.data});
          await c.process.run({command:process.execPath,args:["leader.cjs"],cwd:c.workDir});
        }
        return input.data;
      }}}
    ]};`,
  );
  writeFileSync(
    join(workDir, "leader.cjs"),
    `const fs = require("node:fs");
    require("node:child_process").spawn(process.execPath, ["member.cjs"], {stdio:"ignore"}).unref();
    fs.writeFileSync("leader.pid",String(process.pid));
    setInterval(()=>{ if(fs.existsSync("release-leader")) process.exit(0); },20);
    setTimeout(()=>process.exit(1),90000).unref();`,
  );
  writeFileSync(
    join(workDir, "member.cjs"),
    `const fs = require("node:fs");
    fs.writeFileSync("member.pid",String(process.pid));
    setInterval(()=>{
      if(fs.existsSync("release-member")) {
        fs.writeFileSync("member-finished","yes");
        process.exit(0);
      }
    },20);
    setTimeout(()=>process.exit(1),90000).unref();`,
  );
  function call(args, status = 0) {
    const result = spawnSync(cli, [...args, "--data-dir", dataDir, "--json"], {
      cwd: scratch,
      env: { ...env, npm_config_prefix: join(scratch, "unused-prefix") },
      encoding: "utf8",
      timeout: 20_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  }
  const wait = { timeout: 15_000 };
  const { runId } = call(["run", directory, "--work-dir", workDir]);
  const db = new DatabaseSync(join(dataDir, "system.sqlite"), {
    readOnly: true,
  });
  try {
    await t.waitFor(
      () => readFileSync(join(workDir, "member.pid"), "utf8"),
      wait,
    );
    const leader = Number(readFileSync(join(workDir, "leader.pid"), "utf8"));
    const member = Number(readFileSync(join(workDir, "member.pid"), "utf8"));
    const owner = JSON.parse(
      db.prepare("SELECT record FROM runtime_owner").get().record,
    );
    assert.equal(owner.id, call(["kernel", "status"]).result.instanceId);
    process.kill(owner.pid, "SIGKILL");
    await t.waitFor(
      () => assert.throws(() => process.kill(owner.pid, 0), { code: "ESRCH" }),
      wait,
    );
    writeFileSync(join(workDir, "release-leader"), "");
    await t.waitFor(
      () => assert.throws(() => process.kill(leader, 0), { code: "ESRCH" }),
      wait,
    );
    process.kill(-leader, 0);
    process.kill(member, 0);

    const original = call(["state", runId]).result.snapshot;
    assert.equal(original.state.interruption.phase, "running");
    assert.deepEqual(original.state.status, { kind: "open" });
    assert.deepEqual(call(["result", runId], 3).result, {
      status: "not-ready",
    });
    const history = () => call(["history", runId]).result.entries;
    const blocked = history();
    assert.match(call(["resume", runId], 1).error.message, /cannot verify/);
    assert.deepEqual(call(["state", runId]).result.snapshot, original);
    assert.deepEqual(history(), blocked);

    renameSync(directory, `${directory}-moved`);
    writeFileSync(join(workDir, "release-member"), "");
    const phase = db.prepare("SELECT phase FROM runs WHERE run_id=?");
    // No client request prompts the host to settle after the group goes away.
    await t.waitFor(
      () => assert.equal(phase.get(runId).phase, "finished"),
      wait,
    );
    assert.equal(readFileSync(join(workDir, "member-finished"), "utf8"), "yes");
    const failed = call(["result", runId], 1).result.outcome;
    assert.equal(failed.status.reason, "failed");
    assert.equal(failed.files.length, 1);
    assert.equal(readFileSync(failed.files[0].path, "utf8"), "committed input");
    const settled = history();
    const snapshot = call(["state", runId]).result.snapshot;
    const { port, protocolVersion } = call(["kernel", "status"]).result;
    async function rejected(type, message) {
      const response = await fetch(
        `http://127.0.0.1:${port}/v${protocolVersion}/resume`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId }),
        },
      );
      assert.equal(response.status, 400);
      const { error } = await response.json();
      assert.equal(error.type, type);
      assert.match(error.message, message);
      assert.deepEqual(call(["state", runId]).result.snapshot, snapshot);
      assert.deepEqual(history(), settled);
      assert.deepEqual(call(["result", runId], 1).result.outcome, failed);
    }
    await rejected("load", /original Workflow source/);
    renameSync(`${directory}-moved`, directory);

    const entry = join(directory, "main.js");
    const source = readFileSync(entry, "utf8");
    writeFileSync(entry, source.replace('name:"deliver"', 'name:"renamed"'));
    await rejected("load", /Step 'deliver'/);
    writeFileSync(entry, source);
    const movedWorkDir = `${workDir}-original`;
    renameSync(workDir, movedWorkDir);
    try {
      await rejected("validation", /original Workflow working directory/);
      symlinkSync(directory, workDir);
      try {
        await rejected("validation", /original Workflow working directory/);
      } finally {
        unlinkSync(workDir);
      }
    } finally {
      renameSync(movedWorkDir, workDir);
    }

    assert.deepEqual(call(["resume", runId]).result, { runId });
    await t.waitFor(
      () => assert.equal(phase.get(runId).phase, "finished"),
      wait,
    );
    const outcome = call(["result", runId]).result.outcome;
    assert.equal(outcome.value, "committed input");
    assert.deepEqual(outcome.files, failed.files);
    assert.deepEqual(
      history()
        .filter((e) => e.type === "step" && e.action === "started")
        .map((e) => e.name),
      ["prepare", "deliver", "deliver"],
    );
    assert.equal(history().filter((e) => e.type === "finished").length, 2);
  } finally {
    writeFileSync(join(workDir, "release-leader"), "");
    writeFileSync(join(workDir, "release-member"), "");
    db.close();
  }
  return "Installed CLI recovery: a surviving command group blocked recovery after host and leader exit; the service settled without the package, and only explicit resume retried the unfinished Step.";
}
