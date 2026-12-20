import assert from "node:assert/strict";
import { appendFile, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

test("only local TypeScript implementations enter the program; scripts can ship as resources", async (t) => {
  const root = await fixture(t);
  const main = join(root, "src/main.ts");
  const original = await readFile(main, "utf8");
  await writeFile(join(root, "tsconfig.json"), "invalid editor config");
  await writeFile(join(root, "helper.mjs"), 'export const value = "test";');
  await appendFile(join(root, "loom.yaml"), "resources: [./helper.mjs]\n");
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  assert.match(await readFile(join(root, "dist/helper.mjs"), "utf8"), /test/);
  await writeFile(
    main,
    'import {value} from "../helper.mjs"; export default {kind:"code" as const,fn:()=>value};',
  );
  const js = await check(root);
  assert.ok(!js.passed);
  assert.match(js.issues[0].suggestion ?? "", /\.mts/);
  await writeFile(
    join(root, "helper.d.mts"),
    "export declare const value: string;",
  );
  const local = await check(root);
  assert.ok(!local.passed);
  assert.equal(local.issues[0].code, "UNSUPPORTED_SOURCE");
  await writeFile(join(root, "business.ts"), "export const value=1;");
  await symlink(join(root, "business.ts"), join(root, "linked.ts"));
  await writeFile(main, `import "../linked.js"; ${original}`);
  const linked = await check(root);
  assert.ok(!linked.passed);
  assert.equal(linked.issues[0].file, "linked.ts");
});

test("static and deferred self-imports fail even when a different module would load", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "self-ref",
      version: "1.0.0",
      type: "module",
      exports: { ".": "./src/selected.ts", "./model.js": "./src/selected.ts" },
    }),
  );
  await writeFile(
    join(root, "loom.yaml"),
    'schemaVersion: "0.6"\nname: Self reference\nentry: ./src/main.ts\nfromEntryInput: ./model.ts#adapt\n',
  );
  await writeFile(
    join(root, "model.ts"),
    'export const label = "other"; export const adapt = () => ({});',
  );
  await writeFile(
    join(root, "src/selected.ts"),
    'export const label = "selected";',
  );
  await writeFile(
    join(root, "src/read.ts"),
    'import {label} from "self-ref"; export const read = (): string => label;',
  );
  await writeFile(
    join(root, "src/main.ts"),
    `import {read} from "./read.js";
     export const label = "entry";
     export default {kind:"code" as const, async fn() {
       return [read(), (await import("self-ref/model.js")).label];
     }};`,
  );
  for (const prepare of [check, build]) {
    const result = await prepare(root);
    assert.ok("issues" in result, JSON.stringify(result));
    assert.deepEqual(
      result.issues.map(({ code, file }) => [code, file]),
      [
        ["PACKAGE_SELF_REFERENCE", "src/main.ts"],
        ["PACKAGE_SELF_REFERENCE", "src/read.ts"],
      ],
    );
    assert.match(result.issues[0].message, /'self-ref\/model\.js'/);
    assert.match(result.issues[1]?.message ?? "", /'self-ref'/);
  }
});
