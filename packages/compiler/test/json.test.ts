import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { runProcess } from "../src/typescript.ts";
import { fixture } from "./fixtures/project.ts";

test("recursive JSON schemas compile for Code and Agent without accepting non-JSON returns", async (t) => {
  const root = await fixture(t);
  const metadata = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  metadata.dependencies.zod = "^4.6.7";
  await writeFile(join(root, "package.json"), JSON.stringify(metadata));
  const source = join(root, "src/main.ts");
  await writeFile(
    source,
    `import {code} from "@intloom/loom-sdk";
    import {z} from "zod";
    export const inputSchema = z.json();
    export default code({inputSchema,fn: value => value});`,
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  const invoked = await runProcess(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import entry, {inputSchema} from "./dist/src/main.js";
    for (const value of [null, false, {nested:[1,{deeper:["text",null]}]}]) {
      assert.deepEqual(await entry.fn(inputSchema.parse(value)), value);
    }
    assert.equal(inputSchema.safeParse(new Date()).success, false);
  `,
    ],
    root,
  );
  assert.equal(invoked.code, 0, invoked.output);
  await writeFile(
    source,
    `import {agent} from "@intloom/loom-sdk";
    import {z} from "zod";
    export default agent({instructions:"Return JSON.",resultSchema:z.json()});`,
  );
  const agent = await build(root);
  assert.equal(agent.built, true, JSON.stringify(agent));
  assert.equal(agent.loomJson.entry.kind, "agent");
  await writeFile(
    source,
    `import {code} from "@intloom/loom-sdk";
    import {z} from "zod";
    export const inputSchema=z.json();
    export default code({inputSchema,fn:()=>new Date()});`,
  );
  const invalid = await check(root);
  assert.equal(invalid.passed, false, JSON.stringify(invalid));
  assert.ok(
    invalid.issues.some(
      (issue) => issue.code === "TS2322" && issue.path?.[0] === "entry",
    ),
  );
});
