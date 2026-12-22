import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { compiledLoomSchema } from "@intloom/loom-sdk/framework";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

const header = `loomProtocol: "0.8"
name: Report
entry: ./src/main.ts
migrations:
`;
test("Compiler seals ordered migration roots and checks definitions without running callbacks", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "loom.yaml"),
    `${header}  "1.0.0": ./src/store.ts#move
  "0.10.0": ./src/init.mts
  "0.2.0": ./src/store.ts#first
`,
  );
  await writeFile(
    join(root, "src/store.ts"),
    `import {migration} from "@intloom/loom-sdk";
    export const first=migration({up(){throw new Error("must not run")}});
    export const move=migration({async up(store){await store.set("key",1)},async validate(store){return await store.get("key")===1}});`,
  );
  await writeFile(
    join(root, "src/init.mts"),
    `import {migration} from "@intloom/loom-sdk";
    export default migration({up(){},validate(){throw new Error("must not check")}})`,
  );
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  const manifest = result.loomJson;
  assert.deepEqual(Object.keys(manifest.migrations ?? {}), [
    "0.2.0",
    "0.10.0",
    "1.0.0",
  ]);
  assert.deepEqual(manifest.migrations?.["0.10.0"], {
    module: "./src/init.mjs",
    export: "default",
  });
  assert.ok(
    manifest.artifact.files.find((file) => file.path === "src/store.js"),
  );
  assert.doesNotMatch(
    await readFile(join(root, "dist/loom.json"), "utf8"),
    new RegExp(root),
  );
  assert.ok(
    !compiledLoomSchema.safeParse({
      ...manifest,
      migrations: { "1.0.0": { module: "./missing.js", export: "move" } },
    }).success,
  );
  await writeFile(
    join(root, "src/init.mts"),
    `export default {kind:"migration",up:42} as any`,
  );
  const bad = await check(root);
  assert.ok(!bad.passed);
  assert.equal(bad.issues[0].code, "INVALID_MIGRATION");
  assert.deepEqual(bad.issues[0].path, ["migrations", "0.10.0"]);
});

test("a migration needs protocol 0.8, a released version and a real local definition", async (t) => {
  const root = await fixture(t);
  for (const [schema, version, ref] of [
    ["0.6", "1.0.0", "./src/main.ts"],
    ["0.8", "next", "./src/main.ts"],
    ["0.8", "1.0.1", "./src/main.ts"],
    ["0.8", "1.0.0", "../external.ts"],
    ["0.8", "1.0.0", "./src/missing.ts"],
    ["0.8", "1.0.0", "./src/main.ts"],
  ] as const) {
    await writeFile(
      join(root, "loom.yaml"),
      `${header.replace("0.8", schema)}  "${version}": ${ref}\n`,
    );
    const result = await check(root);
    assert.ok(!result.passed, JSON.stringify(result));
    assert.equal(
      result.issues[0].path?.[0],
      schema === "0.8" ? "migrations" : "loomProtocol",
      JSON.stringify(result),
    );
  }
});
