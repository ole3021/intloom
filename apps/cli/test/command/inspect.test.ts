import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fixture } from "../../../../packages/compiler/test/fixtures/source.ts";

test("loom inspect shows static call paths, filters entries and leaves existing output untouched", async (t) => {
  const cwd = await fixture(t);
  const cli = fileURLToPath(new URL("../../dist/bin.js", import.meta.url));
  const inspect = (status: number, ...args: string[]) => {
    const child = spawnSync(
      process.execPath,
      [cli, "loom", "inspect", ...args],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, INTLOOM_CLI_LANG: "en", HOME: cwd },
      },
    );
    assert.equal(child.status, status, child.stdout + child.stderr);
    return child.stdout;
  };
  await mkdir(join(cwd, "dist"));
  const prior = join(cwd, "dist", "loom.json");
  await writeFile(prior, "previous build");
  await writeFile(
    join(cwd, "loom.yaml"),
    `loomProtocol: "0.8"
name: Documents
defaultEntry: read
entries:
  summarize: ./src/main.ts#summarize
  read: ./src/main.ts#read
`,
  );
  const source = join(cwd, "src/main.ts");
  await writeFile(
    source,
    `
    import {agent,code,workflow} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    export const read=code({fn:()=>null});
    const checker=agent({instructions:"Check",modelPurpose:"reasoning",tools:[
      code({name:"lookup",description:"Look up a term",fn:()=>"term"})
    ]});
    const review=workflow({inputSchema:z.string(),outputSchema:z.string()})
      .step("check",checker,{modelOptions:{reasoningEffort:"high"},
        route:{select:()=>"done" as const,cases:{done:"[END_WORKFLOW]"}}})
      .build();
    export const summarize=workflow({inputSchema:z.array(z.string()),outputSchema:z.array(z.string())})
      .forEach("documents",f=>f.step("review",review))
      .map("copy",(values)=>{if(values.length)throw Error("not a preview");return values;})
      .build();
  `,
  );
  const text = inspect(0);
  assert.match(
    text,
    /documents\.review\.check {2}agent {2}reasoning {2}reasoningEffort=high.*lookup.*select.*done → \[END_WORKFLOW\]/,
  );
  assert.match(text, /copy {2}map/);
  assert.match(text, /Entry {2}summarize {2}workflow/);
  assert.match(text, /Entry {2}read {2}\[Default\] {2}code/);
  const overview = JSON.parse(inspect(0, "--json")).result;
  assert.deepEqual(Object.keys(overview.entries), ["summarize", "read"]);
  assert.equal(overview.defaultEntry, "read");
  const preview = JSON.parse(inspect(0, cwd, "--entry", "summarize", "--json"));
  assert.equal(preview.command, "loom inspect");
  assert.equal(preview.sourceDir, cwd);
  assert.equal(preview.result.passed, true);
  assert.equal(preview.result.defaultEntry, "read");
  assert.deepEqual(Object.keys(preview.result.entries), ["summarize"]);
  const { definition, tools } = preview.result.entries.summarize;
  assert.equal(definition.input.schema.items.type, "string");
  assert.equal(definition.result.schema.items.type, "string");
  assert.equal(definition.steps[0].steps[0].steps[0].route.select, true);
  assert.equal(tools.steps["documents.review.check"][0].name, "lookup");
  const missing = JSON.parse(inspect(2, "--entry", "missing", "--json"));
  assert.equal(missing.error.details.reason, "unknown-entry");
  await writeFile(source, "invalid syntax");
  const broken = JSON.parse(inspect(1, "--json"));
  assert.equal(broken.result.passed, false);
  assert.ok(broken.result.issues.length);
  assert.equal(await readFile(prior, "utf8"), "previous build");
  assert.ok(!(await readdir(cwd)).includes(".intloom"));
});
