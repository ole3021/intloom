import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

test("Workflow questions and Agent ask metadata never invoke a question factory during inspection", async (t) => {
  const root = await fixture(t, "workflow");
  await writeFile(
    join(root, "src/report.ts"),
    `import {workflow,agent,ask} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    export default workflow({inputSchema:z.string(),outputSchema:z.string()})
      .step("review",ask(():{mode:"confirm";question:string}=>{throw new Error("not during inspection")}))
      .step("plan",agent({instructions:"Plan.",ask:true}),{input:{transform:()=> "Review"}})
      .build();`,
  );
  assert.ok((await check(root)).passed);
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  assert.ok("entries" in result.loomJson);
  assert.equal(result.loomJson.artifact.formatVersion, 4);
  assert.equal(
    result.loomJson.entries.main?.definition.steps?.[0]?.kind,
    "ask",
  );
  assert.equal(
    result.loomJson.entries.main?.tools?.steps?.plan?.[0]?.name,
    "askUser",
  );
});
