import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

test("Workflow questions and the Agent ask tool belong to Format 2; checking never invokes a question factory", async (t) => {
  const root = await fixture(t, "workflow");
  await writeFile(
    join(root, "src/report.ts"),
    `import {workflow,agent} from "@intloom/loom-sdk";
    export default workflow()
      .step("review",{ask:():{mode:"confirm";question:string}=>{throw new Error("not during inspection")}})
      .step("plan",{exec:agent({instructions:"Plan.",ask:true}),input:{transform:()=> "Review"}})
      .build();`,
  );
  const old = await check(root);
  assert.ok(!old.passed);
  assert.equal(
    old.issues[0]?.code,
    "UNSUPPORTED_SCHEMA_FEATURE",
    JSON.stringify(old),
  );
  await writeFile(
    join(root, "loom.yaml"),
    'schemaVersion: "0.7"\nname: Fixture\nentry: ./src/report.ts\n',
  );
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  assert.ok("entry" in result.loomJson);
  assert.equal(result.loomJson.artifact.formatVersion, 2);
  assert.equal(result.loomJson.artifact.definition.steps?.[0]?.kind, "ask");
  assert.equal(result.loomJson.tools?.steps?.plan?.[0]?.name, "askUser");
});
