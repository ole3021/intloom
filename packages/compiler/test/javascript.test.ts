import assert from "node:assert/strict";
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";
import { runProcess } from "../src/typescript.ts";
import { fixture } from "./fixtures/project.ts";

async function sidecarProject(t: TestContext) {
  const root = await fixture(t);
  const files = {
    "main.ts": `import {ready} from "./helper.js";
      import type {Unused} from "./unused.js"; export type {Unused};
      export default {kind: "code" as const, fn: () => ready()};`,
    "helper.js": 'export * from "./bridge.js";',
    "helper.d.ts": 'export declare const ready: () => Promise<"ready">;',
    "bridge.ts": `export type * from "./unused.js";
      import "./setup.js";
      export enum Label { Text = 'import("./fake.js")' }
      export namespace Worker {
        export const literal = 'import("./fake.js")';
        export async function ready() {return (await import("./leaf.mjs")).ready();}
      }
      export const ready = Worker.ready;`,
    "bridge.js": 'throw new Error("Use the TypeScript source");',
    "leaf.mjs": 'export const ready = () => "ready";',
    "leaf.d.mts": 'export declare const ready: () => "ready";',
    "setup.js": "export {};",
    "setup.d.ts": "export {};",
    "unused.d.ts": "export interface Unused { value: string; }",
    "unused.js": 'throw new Error("A type-only dependency must not load");',
    "unrelated.js":
      'throw new Error("Do not scan the entire source directory");',
  };
  for (const [name, content] of Object.entries(files))
    await writeFile(join(root, "src", name), content);
  return root;
}

test("local JavaScript sidecars retain the complete runtime graph without type-only implementations", async (t) => {
  const root = await sidecarProject(t);
  assert.deepEqual(await check(root), { passed: true });
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  const files = await readdir(join(root, "dist/src"));
  assert.ok(files.includes("helper.js"));
  assert.ok(files.includes("leaf.mjs"));
  assert.ok(files.includes("setup.js"));
  assert.ok(files.includes("unused.d.ts"));
  assert.ok(!files.includes("unused.js"));
  assert.ok(!files.includes("unrelated.js"));
  assert.match(
    await readFile(join(root, "dist/src/bridge.js"), "utf8"),
    /Worker/,
  );
  assert.equal(
    await readFile(join(root, "dist/src/helper.d.ts"), "utf8"),
    await readFile(join(root, "src/helper.d.ts"), "utf8"),
  );

  const consumer = await mkdtemp(join(tmpdir(), "intloom-js-graph-consumer-"));
  t.after(() => rm(consumer, { recursive: true, force: true }));
  await cp(join(root, "dist"), join(consumer, "node_modules/@fixture/code"), {
    recursive: true,
  });
  await rm(join(root, "src"), { recursive: true });
  await writeFile(join(consumer, "package.json"), '{"type":"module"}');
  await writeFile(
    join(consumer, "consume.ts"),
    'import entry from "@fixture/code"; const result: Promise<"ready"> = entry.fn(); void result;',
  );
  const checked = await runProcess(
    process.execPath,
    [
      fileURLToPath(
        new URL("../node_modules/typescript/bin/tsc", import.meta.url),
      ),
      "--noEmit",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2022",
      "consume.ts",
    ],
    consumer,
  );
  assert.equal(checked.code, 0, checked.output);
  const invoked = await runProcess(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import assert from "node:assert/strict"; import entry from "@fixture/code"; assert.equal(await entry.fn(), "ready");',
    ],
    consumer,
  );
  assert.equal(invoked.code, 0, invoked.output);
});

test("JavaScript implementations behind declarations still receive type and dependency checks", async (t) => {
  const root = await sidecarProject(t);
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        types: ["node"],
        typeRoots: [
          fileURLToPath(
            new URL("../../../node_modules/@types", import.meta.url),
          ),
        ],
      },
    }),
  );
  for (const [source, code] of [
    [
      'import "node:fs"; export const ready = () => "ready";',
      "UNMANAGED_CAPABILITY",
    ],
    [
      'import "es-module-lexer"; export const ready = () => "ready";',
      "UNDECLARED_DEPENDENCY",
    ],
    ["export const ready = (value) => value;", "TS7006"],
  ] as const) {
    await writeFile(join(root, "src/leaf.mjs"), source);
    const result = await check(root);
    assert.equal(result.passed, false, JSON.stringify(result));
    assert.ok(
      result.issues.some(
        (issue) => issue.code === code && issue.file === "src/leaf.mjs",
      ),
    );
  }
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
