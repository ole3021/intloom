import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";
import { runProcess } from "../src/typescript/program.ts";
import { fixture } from "./fixtures/source.ts";

async function sourceWithTypes(t: TestContext, declaration: string) {
  const root = await fixture(t);
  await rm(join(root, "node_modules"));
  await mkdir(join(root, "node_modules"));
  await writeFile(
    join(root, "src/main.ts"),
    'export type {Value} from "./types.js"; export default {kind:"code" as const,fn:()=>"ready"};',
  );
  await writeFile(join(root, "src/types.ts"), declaration);
  return root;
}

async function metadata(
  root: string,
  field: "dependencies" | "devDependencies",
  name: string,
) {
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "@fixture/code",
      version: "1.0.0",
      type: "module",
      [field]: { [name]: "1.0.0" },
    }),
  );
}

async function consumer(
  t: TestContext,
  root: string,
  dependencies: Readonly<Record<string, string>>,
  usage: string,
  types: readonly string[] = [],
  expectedError?: RegExp,
) {
  const directory = await mkdtemp(
    join(tmpdir(), "intloom-declaration-consumer-"),
  );
  t.after(() => rm(directory, { recursive: true, force: true }));
  await cp(join(root, "dist"), join(directory, "node_modules/@fixture/code"), {
    recursive: true,
  });
  for (const [name, source] of Object.entries(dependencies))
    await cp(source, join(directory, "node_modules", name), {
      recursive: true,
    });
  await rm(join(root, "src"), { recursive: true, force: true });
  await writeFile(join(directory, "package.json"), '{"type":"module"}');
  await writeFile(
    join(directory, "main.ts"),
    `import type {Value} from "@fixture/code"; ${usage}`,
  );
  await writeFile(
    join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        strict: true,
        noEmit: true,
        types,
      },
      files: ["main.ts"],
    }),
  );
  const result = await runProcess(
    process.execPath,
    [
      fileURLToPath(
        new URL("../node_modules/typescript/bin/tsc", import.meta.url),
      ),
      "-p",
      "tsconfig.json",
      "--pretty",
      "false",
    ],
    directory,
  );
  if (expectedError) {
    assert.notEqual(result.code, 0);
    assert.match(result.output, expectedError);
  } else assert.equal(result.code, 0, result.output);
}

test("declaration imports require the package that supplies the resolved types", async (t) => {
  const require = createRequire(import.meta.url);
  const types = dirname(require.resolve("@types/semver/package.json"));
  const runtime = dirname(require.resolve("semver/package.json"));
  {
    const root = await sourceWithTypes(
      t,
      'export type { Options as Value } from "semver";',
    );
    await mkdir(join(root, "node_modules/@types"));
    await symlink(types, join(root, "node_modules/@types/semver"));
    await symlink(runtime, join(root, "node_modules/semver"));
    await metadata(root, "dependencies", "semver");
    const rejected = await check(root);
    assert.equal(rejected.passed, false);
    assert.ok(
      rejected.issues.some(
        (issue) =>
          issue.code === "UNDECLARED_DEPENDENCY" &&
          issue.message.includes("@types/semver"),
      ),
    );
    await metadata(root, "dependencies", "@types/semver");
    const built = await build(root);
    assert.equal(built.built, true, JSON.stringify(built));
    const usage = "const options: Value = {loose:true}; void options;";
    await consumer(t, root, { "@types/semver": types }, usage);
    await consumer(
      t,
      root,
      { semver: runtime },
      usage,
      [],
      /TS7016: .*'semver'/,
    );
  }
  const root = await sourceWithTypes(t, "export type Value = string;");
  await mkdir(join(root, "node_modules/@types"));
  await symlink(types, join(root, "node_modules/@types/semver"));
  await symlink(runtime, join(root, "node_modules/semver"));
  await metadata(root, "dependencies", "@types/semver");
  await writeFile(
    join(root, "src/main.ts"),
    'import semver from "semver"; export default {kind:"code" as const, fn:()=>semver.valid("1.2.3")};',
  );
  const rejected = await check(root);
  assert.equal(rejected.passed, false);
  assert.ok(
    rejected.issues.some(
      (issue) =>
        issue.code === "UNDECLARED_DEPENDENCY" &&
        issue.message.includes("runtime package dependency"),
    ),
  );
});

test("an inferred declaration import is resolved from the emitted package", async (t) => {
  const root = await sourceWithTypes(t, "");
  const factory = join(root, "node_modules/options-factory");
  await mkdir(factory);
  await writeFile(
    join(factory, "package.json"),
    JSON.stringify({
      name: "options-factory",
      version: "1.0.0",
      type: "module",
      exports: {
        ".": { types: "./index.d.ts", import: "./index.js" },
        "./model": { types: "./model.d.ts" },
      },
    }),
  );
  await writeFile(
    join(factory, "model.d.ts"),
    "export interface Options { loose: boolean }",
  );
  await writeFile(
    join(factory, "index.d.ts"),
    'export function make(): import("./model.js").Options;',
  );
  await writeFile(
    join(factory, "index.js"),
    "export function make() { return {loose:true} }",
  );
  await writeFile(
    join(root, "src/main.ts"),
    'import {make} from "options-factory"; export function options() { return make(); } export type Value = ReturnType<typeof options>; export default {kind:"code" as const, fn:()=>"ready"};',
  );
  await metadata(root, "devDependencies", "options-factory");
  const rejected = await check(root);
  assert.equal(rejected.passed, false, JSON.stringify(rejected));
  assert.ok(
    rejected.issues.some(
      (issue) =>
        issue.code === "UNDECLARED_DEPENDENCY" &&
        issue.message.includes("'options-factory/model'"),
    ),
    JSON.stringify(rejected),
  );
  await metadata(root, "dependencies", "options-factory");
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(
    t,
    root,
    { "options-factory": factory },
    "const value: Value = {loose:true}; void value;",
  );
});

test("secondary declarations neither escape dependency checks nor replace the schema consumer", async (t) => {
  const root = await fixture(t);
  const main = join(root, "src/main.ts");
  await writeFile(
    join(root, "src/extra.ts"),
    'export type {ZodType} from "zod";',
  );
  const source = `import {z} from "@intloom/loom-sdk/zod";
    export const inputSchema = z.string();
    export default {kind:"code" as const, fn:(text:string)=>{void import("./extra.ts");return text}};`;
  await writeFile(main, source);
  const missing = await check(root);
  assert.ok(!missing.passed);
  assert.equal(missing.issues[0].file, "src/extra.ts");
  assert.equal(missing.issues[0].code, "UNDECLARED_DEPENDENCY");
  await writeFile(
    join(root, "src/extra.ts"),
    'export type {CodeContext} from "@intloom/loom-sdk";',
  );
  assert.deepEqual(await check(root), { passed: true });
  await writeFile(
    main,
    source
      .replace("inputSchema =", "inputSchema: unknown =")
      .replace("text:string", "text:unknown")
      .replace("return text", "return String(text)"),
  );
  const hidden = await check(root);
  assert.ok(!hidden.passed);
  assert.match(hidden.issues[0].message, /must expose the input schema/);
});

test("only declared Node types are enabled regardless of editor settings", async (t) => {
  const root = await sourceWithTypes(t, "export type Value = string;");
  await mkdir(join(root, "node_modules/@types"));
  await symlink(
    dirname(createRequire(import.meta.url).resolve("@types/node/package.json")),
    join(root, "node_modules/@types/node"),
    "junction",
  );
  await writeFile(
    join(root, "src/main.ts"),
    'import {basename} from "node:path"; export default {kind:"code" as const,fn:()=>basename("/work/ready")};',
  );
  const undeclared = await check(root);
  assert.ok(!undeclared.passed);
  assert.match(undeclared.issues[0].message, /node:path/);
  assert.match(undeclared.issues[0].suggestion ?? "", /@types\/node/);
  await writeFile(
    join(root, "tsconfig.json"),
    '{"compilerOptions":{"types":[]}}',
  );
  await metadata(root, "devDependencies", "@types/node");
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  const pkg = JSON.parse(
    await readFile(join(root, "dist/package.json"), "utf8"),
  );
  assert.ok(!("devDependencies" in pkg));
});

test("public Node builtin imports require consumer types while implementation imports do not", async (t) => {
  const require = createRequire(import.meta.url);
  const nodeTypes = dirname(require.resolve("@types/node/package.json"));
  const undiciTypes = dirname(
    createRequire(join(nodeTypes, "package.json")).resolve(
      "undici-types/package.json",
    ),
  );
  for (const kind of ["emitted", "side-effect"]) {
    const root = await sourceWithTypes(
      t,
      'export type Value = import("node:fs").ReadStream;',
    );
    await mkdir(join(root, "node_modules/@types"));
    await symlink(nodeTypes, join(root, "node_modules/@types/node"));
    if (kind === "side-effect")
      await writeFile(
        join(root, "src/main.ts"),
        'import "node:path"; export type Value = string; export default {kind:"code" as const,fn:()=>"ready"};',
      );
    await metadata(root, "devDependencies", "@types/node");
    const rejected = await build(root);
    assert.equal(rejected.built, false, JSON.stringify(rejected));
    assert.ok(
      rejected.issues.some(
        (issue) =>
          issue.code === "UNDECLARED_DEPENDENCY" &&
          issue.message.includes("@types/node"),
      ),
    );
    await metadata(root, "dependencies", "@types/node");
    const built = await build(root);
    assert.equal(built.built, true, JSON.stringify(built));
    await consumer(
      t,
      root,
      { "@types/node": nodeTypes, "undici-types": undiciTypes },
      "export type Input = Value;",
      ["node"],
    );
  }
  const root = await sourceWithTypes(t, "export type Value = string;");
  await mkdir(join(root, "node_modules/@types"));
  await symlink(nodeTypes, join(root, "node_modules/@types/node"));
  await metadata(root, "devDependencies", "@types/node");
  await writeFile(
    join(root, "src/main.ts"),
    'import {basename} from "node:path"; export type Value = string; export default {kind:"code" as const,fn:()=>basename("/work/ready")};',
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(t, root, {}, 'const value: Value = "ready"; void value;');
});
