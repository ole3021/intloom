import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { jsonFile, readJson } from "./consumer.mjs";

export function verifyStoreUpgrade(t, installation) {
  const { author, json, raw } = installation;
  const { call, question, submit, outcome, dataDir } = installation.instance(
    t,
    "shared store",
  );
  const dir = join(author, "inventory");
  const dist = join(dir, "dist");
  const pkg = join(dir, "package.json");
  json(["loom", "init", dir, "--name", "@fixture/inventory", "--json"]);
  const metadata = readJson(pkg);
  const build = (version) => {
    jsonFile(pkg, { ...metadata, version });
    assert.ok(json(["loom", "build", dir, "--json"]).result.built);
    const manifest = readJson(join(dist, "loom.json"));
    assert.equal(manifest.artifact.formatVersion, 5);
    return manifest;
  };
  const entry = join(dir, "main.ts");
  const declaration = `loomProtocol: "0.8"
name: Inventory
entry: ./main.ts
`;
  writeFileSync(join(dir, "loom.yaml"), declaration);
  writeFileSync(
    entry,
    `import {ask,code,workflow,loomInputSchema} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    const seed=code({async fn(_,c){
      await c.storage.set("old",12,{scope:"loom"});
      return "seeded";
    }});
    export default workflow({inputSchema:loomInputSchema,outputSchema:z.null()})
      .step("seed",seed)
      .step("approve",ask({mode:"text",question:"Initials?",schema:z.string().trim().min(2).toUpperCase()}),
        {output:answer=>answer.value})
      .step("finish",code({fn(input:string){
        throw Error("Rejected by "+input);
      }})).build();`,
  );
  assert.equal(build("1.0.0").entries.main.definition.steps[1].kind, "ask");
  const variable = "INTLOOM_STOCK";
  const environment = { env: { [variable]: "private-stock-value" } };
  const { runId } = call(
    ["run", dist, "--detach", "--env", variable],
    0,
    environment,
  );
  const id = question(runId);
  call(["pause", runId]);
  const follow = () => {
    const read = raw([runId, "--data-dir", dataDir], { timeout: 10000 });
    assert.equal(read.status, 0, read.stderr);
    assert.equal(read.stdout, "");
    assert.ok(
      read.stderr.includes(`intloom resume ${runId} --data-dir '${dataDir}'`),
    );
    return read.stderr;
  };
  assert.match(follow(), /已暂停/);
  assert.equal(call(["wait", runId], 3).result.reason, "paused");
  writeFileSync(
    join(dir, "loom.yaml"),
    `${declaration}migrations:
  "2.0.0": ./v2.ts
`,
  );
  writeFileSync(
    join(dir, "v2.ts"),
    `import {migration} from "@intloom/loom-sdk";
    export default migration({
      async up(store){
        const value=await store.get("old");
        if(typeof value!=="number")throw Error("Missing old value");
        await store.set("new",value*100);
        await store.delete("old");
      },
      async validate(store){return await store.get("new")===1200}
    });`,
  );
  writeFileSync(
    entry,
    `import {code} from "@intloom/loom-sdk";
    export default code({fn:(_,ctx)=>ctx.storage.get("new",{scope:"loom"})});`,
  );
  assert.equal(build("2.0.0").migrations["2.0.0"].module, "./v2.js");
  assert.equal(
    call(["loom", "info", dist]).result.store.status,
    "migration-required",
  );
  const migrate = ["loom", "migrate", dist];
  assert.equal(
    call(["run", dist], 1).error.details.reason,
    "migration-required",
  );
  assert.deepEqual(call(migrate, 1).error.details.open, [runId]);
  call(["resume", runId, "--env", variable], 0, environment);
  assert.equal(question(runId), id);
  call(["kernel", "stop"]);
  assert.equal(call(["answer", id, "a"], 2).result.status, "pending");
  assert.deepEqual(call(["answer", id, " ada "]).result, {
    status: "accepted",
    resumeRequired: true,
  });
  assert.match(follow(), /回答已保存/);
  assert.equal(call(["wait", runId], 3).result.reason, "interrupted");
  assert.equal(call(["answer", id, "bob"], 1).result.status, "answered");
  assert.deepEqual(call(["resume", runId], 1).error.details.missing, [
    variable,
  ]);
  call(["resume", runId, "--env", variable], 0, environment);
  const failure = outcome(runId, 1);
  assert.equal(failure.failedStep, "finish");
  assert.deepEqual(call(["wait", runId], 1).result, {
    status: "ready",
    reason: "failed",
    outcome: failure,
  });
  assert.match(
    raw(["wait", runId, "--data-dir", dataDir]).stderr,
    /失败步骤 +finish/,
  );
  assert.match(JSON.stringify(failure.error), /Rejected by ADA/);
  const blocked = call(migrate, 1).error.details;
  assert.equal(blocked.reason, "migration-blocked");
  assert.deepEqual(blocked.resumable, [runId]);
  const message = raw([...migrate, "--data-dir", dataDir]).stderr;
  assert.ok(message.includes(`intloom abandon ${runId}`));
  call(["abandon", runId, "--confirm"]);
  assert.deepEqual(call(migrate).result.applied, ["2.0.0"]);
  assert.equal(outcome(submit(dist)).value, 1200);
  assert.deepEqual(outcome(runId, 1), failure);
  const history = call(["history", runId]).result.entries;
  assert.equal(history.at(-1).type, "resume-abandoned");
  assert.equal(
    history.filter(
      (e) =>
        e.type === "step" && e.name === "approve" && e.action === "started",
    ).length,
    1,
  );
  assert.ok(!JSON.stringify(history).includes(environment.env[variable]));
}
