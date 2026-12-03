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
import { dirname, join, relative } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";
import { runProcess } from "../src/typescript.ts";
import { fixture } from "./fixtures/project.ts";

async function project(t: TestContext, declaration: string) {
  const root = await fixture(t);
  await rm(join(root, "node_modules"));
  await mkdir(join(root, "node_modules"));
  await writeFile(
    join(root, "src/main.ts"),
    'export type {Value} from "./types.js"; export default {kind:"code" as const,fn:()=>"ready"};',
  );
  await writeFile(join(root, "src/types.d.ts"), declaration);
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

test("stripInternal may remove private types but cannot break the published entry", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "loom.yaml"),
    'schemaVersion: "0.6"\nname: Public types\nentry: ./src/selected.mts#run\n',
  );
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { stripInternal: true, skipLibCheck: true },
    }),
  );
  await writeFile(
    join(root, "src/selected.mts"),
    'export type {Value} from "./model.js"; export const run = {kind:"code" as const,fn:()=>"ready"};',
  );
  const model = join(root, "src/model.ts");
  const publicType = "export interface Value {label:string}";
  const privateType = "/** @internal */\nexport interface PrivateOnly {}";
  await writeFile(model, `/** @internal */\n${publicType}\n${privateType}`);
  for (const prepare of [check, build]) {
    const result = await prepare(root);
    assert.ok("issues" in result, JSON.stringify(result));
    const [issue] = result.issues;
    assert.equal(issue.code, "TS2305");
    assert.equal(issue.file, "src/selected.mts");
    assert.match(issue.message, /public declaration/i);
    assert.match(
      issue.message,
      /Module '"\.\/model.js"' has no exported member 'Value'/,
    );
    assert.match(issue.suggestion ?? "", /@internal/);
    assert.doesNotMatch(JSON.stringify(issue), /\.intloom-prepare-/);
  }
  await writeFile(model, `${publicType}\n${privateType}`);
  assert.deepEqual(await check(root), { passed: true });
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.doesNotMatch(
    await readFile(join(root, "dist/src/model.d.ts"), "utf8"),
    /PrivateOnly/,
  );
  await consumer(
    t,
    root,
    {},
    'const value: Value = {label:"ready"}; void value;',
  );
});

test("an invalid handwritten public declaration reports its original location and a repair", async (t) => {
  const root = await project(
    t,
    '// Public API\nexport type {Value} from "./model.js";',
  );
  const model = join(root, "src/model.d.ts");
  await writeFile(model, "export interface Other {}");
  for (const prepare of [check, build]) {
    const result = await prepare(root);
    assert.ok("issues" in result, JSON.stringify(result));
    const [issue] = result.issues;
    assert.equal(issue.code, "TS2305");
    assert.equal(issue.file, "src/types.d.ts");
    assert.equal(issue.line, 2);
    assert.match(issue.message, /Value/);
    assert.match(issue.suggestion ?? "", /declaration/);
  }
  await writeFile(model, "export interface Value {label:string}");
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  await consumer(
    t,
    root,
    {},
    'const value: Value = {label:"ready"}; void value;',
  );
});

test("author-only ambient types cannot satisfy the published entry", async (t) => {
  const root = await project(t, "export type Value = LocalEditorFixture;");
  const editor = join(root, "node_modules/@types/editor-env");
  await mkdir(editor, { recursive: true });
  await writeFile(
    join(editor, "index.d.ts"),
    "interface LocalEditorFixture { label: string }",
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "@fixture/code",
      version: "1.0.0",
      type: "module",
      optionalDependencies: { "@types/node": "*" },
    }),
  );
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { types: ["editor-env"] } }),
  );
  const result = await check(root);
  assert.ok(!result.passed, JSON.stringify(result));
  assert.ok(
    result.issues.some(
      (issue) =>
        issue.file === "src/types.d.ts" &&
        issue.code === "TS2304" &&
        issue.message.includes("LocalEditorFixture"),
    ),
    JSON.stringify(result),
  );
  await writeFile(
    join(root, "src/types.d.ts"),
    "export interface Value { label: string }",
  );
  assert.deepEqual(await check(root), { passed: true });
});

test("the published entry resolves dependency exports without author paths", async (t) => {
  const root = await project(
    t,
    'export type {Options as Value} from "type-provider";',
  );
  const provider = join(root, "node_modules/type-provider");
  await mkdir(provider);
  await metadata(root, "dependencies", "type-provider");
  await writeFile(
    join(provider, "package.json"),
    JSON.stringify({
      name: "type-provider",
      version: "1.0.0",
      type: "module",
      exports: { ".": { types: "./index.d.ts" } },
    }),
  );
  const declaration = "export interface Options { label: string }";
  await writeFile(join(provider, "preview.d.ts"), declaration);
  await writeFile(join(provider, "index.d.ts"), "export {};");
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        paths: {
          "type-provider": ["./node_modules/type-provider/preview.d.ts"],
        },
      },
    }),
  );
  const rejected = await check(root);
  assert.ok(!rejected.passed, JSON.stringify(rejected));
  assert.equal(rejected.issues[0].file, "src/types.d.ts");
  assert.equal(rejected.issues[0].code, "TS2305");
  assert.match(rejected.issues[0].message, /Options/);
  await writeFile(join(provider, "index.d.ts"), declaration);
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  await consumer(
    t,
    root,
    { "type-provider": provider },
    'const value: Value = {label:"ok"}; void value;',
  );
});

test("package-name self-references fail in emitted and handwritten declarations", async (t) => {
  const root = await project(
    t,
    'export type Value = import("@fixture/code/model").Model;',
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "@fixture/code",
      version: "1.0.0",
      type: "module",
      exports: { "./model": "./src/model.ts" },
    }),
  );
  await writeFile(
    join(root, "src/model.ts"),
    "export interface Model { label: string }",
  );
  const entry = `export type {Model} from "@fixture/code/model";
    export type {Value} from "./types.js";
    export default {kind:"code" as const, fn: () => "ready"};`;
  await writeFile(join(root, "src/main.ts"), entry);
  for (const prepare of [check, build]) {
    const result = await prepare(root);
    assert.ok("issues" in result, JSON.stringify(result));
    assert.deepEqual(result.issues.map(({ file }) => file).sort(), [
      "src/main.ts",
      "src/types.d.ts",
    ]);
    for (const issue of result.issues) {
      assert.equal(issue.code, "PACKAGE_SELF_REFERENCE");
      assert.match(issue.message, /@fixture\/code\/model/);
      assert.match(issue.suggestion ?? "", /relative/);
    }
  }
  await writeFile(
    join(root, "src/main.ts"),
    entry.replace("@fixture/code/model", "./model.js"),
  );
  await writeFile(
    join(root, "src/types.d.ts"),
    'export type Value = import("./model.js").Model;',
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(t, root, {}, 'const value: Value = {label:"ok"}; void value;');
});

test("declaration imports require the package that supplies the resolved types", async (t) => {
  const require = createRequire(import.meta.url);
  const types = dirname(require.resolve("@types/semver/package.json"));
  const runtime = dirname(require.resolve("semver/package.json"));
  for (const handwritten of [false, true]) {
    const declaration = 'export type { Options as Value } from "semver";';
    const root = await project(t, declaration);
    if (!handwritten)
      await writeFile(
        join(root, "src/main.ts"),
        `${declaration} export default {kind:"code" as const,fn:()=>"ready"};`,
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
  const root = await project(t, "export type Value = string;");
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
  const root = await project(t, "");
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

test("retained reference paths must resolve to files in the delivered package", async (t) => {
  const root = await project(t, "");
  const outside = await mkdtemp(join(tmpdir(), "intloom-author-types-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const ambient = "interface SharedOptions { loose: boolean }";
  await writeFile(join(outside, "options.d.ts"), ambient);
  const declaration = join(root, "src/types.d.ts");
  for (const [path, code] of [
    [
      relative(dirname(declaration), join(outside, "options.d.ts")),
      "EXTERNAL_MODULE",
    ],
    ["./missing.d.ts", "MISSING_IMPORT"],
  ] as const) {
    await writeFile(
      declaration,
      `/// <reference path="${path}" />\nexport type Value = SharedOptions;`,
    );
    for (const prepare of [check, build]) {
      const result = await prepare(root);
      assert.ok("issues" in result, JSON.stringify(result));
      assert.ok(
        result.issues.some(
          (issue) => issue.file === "src/types.d.ts" && issue.code === code,
        ),
        JSON.stringify(result),
      );
    }
  }
  await writeFile(join(root, "src/options.d.ts"), ambient);
  await writeFile(
    declaration,
    '/// <reference path="./options.d.ts" />\nexport type Value = SharedOptions;',
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(
    t,
    root,
    {},
    "const options: Value = {loose:true}; void options;",
  );
  const emitted = await project(t, ambient);
  await writeFile(
    join(emitted, "src/main.ts"),
    '/// <reference path="./types.d.ts" preserve="true" />\nexport type Value = SharedOptions; export default {kind:"code" as const,fn:()=>"ready"};',
  );
  const result = await build(emitted);
  assert.equal(result.built, true, JSON.stringify(result));
  await consumer(
    t,
    emitted,
    {},
    "const options: Value = {loose:true}; void options;",
  );
});

test("public Node builtin imports require consumer types while implementation imports do not", async (t) => {
  const require = createRequire(import.meta.url);
  const nodeTypes = dirname(require.resolve("@types/node/package.json"));
  const undiciTypes = dirname(
    createRequire(join(nodeTypes, "package.json")).resolve(
      "undici-types/package.json",
    ),
  );
  for (const kind of ["emitted", "handwritten", "side-effect"] as const) {
    const root = await project(
      t,
      'export type Value = import("fs").ReadStream;',
    );
    await mkdir(join(root, "node_modules/@types"));
    await symlink(nodeTypes, join(root, "node_modules/@types/node"));
    await writeFile(
      join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { types: ["node"] } }),
    );
    if (kind === "emitted")
      await writeFile(
        join(root, "src/main.ts"),
        'export type {ReadStream as Value} from "node:fs"; export default {kind:"code" as const,fn:()=>"ready"};',
      );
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
  const root = await project(t, "export type Value = string;");
  await mkdir(join(root, "node_modules/@types"));
  await symlink(nodeTypes, join(root, "node_modules/@types/node"));
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { types: ["node"] } }),
  );
  await metadata(root, "devDependencies", "@types/node");
  await writeFile(
    join(root, "src/main.ts"),
    'import {basename} from "node:path"; export type Value = string; export default {kind:"code" as const,fn:()=>basename("/work/ready")};',
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(t, root, {}, 'const value: Value = "ready"; void value;');
});

test("public Node type references require @types/node for independent consumers", async (t) => {
  const root = await project(
    t,
    '/// <reference types="node" />\nexport interface Value { handle: NodeJS.Timeout }',
  );
  const require = createRequire(import.meta.url);
  const nodeTypes = dirname(require.resolve("@types/node/package.json"));
  const undiciTypes = dirname(
    createRequire(join(nodeTypes, "package.json")).resolve(
      "undici-types/package.json",
    ),
  );
  await mkdir(join(root, "node_modules/@types"));
  await symlink(nodeTypes, join(root, "node_modules/@types/node"));
  await metadata(root, "devDependencies", "@types/node");
  const rejected = await build(root);
  assert.equal(rejected.built, false, JSON.stringify(rejected));
  assert.deepEqual(
    rejected.issues.map((issue) => ({ code: issue.code, file: issue.file })),
    [{ code: "UNDECLARED_DEPENDENCY", file: "src/types.d.ts" }],
  );
  assert.match(rejected.issues[0]?.message ?? "", /@types\/node/);
  await metadata(root, "dependencies", "@types/node");
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(
    t,
    root,
    { "@types/node": nodeTypes, "undici-types": undiciTypes },
    "export type Timer = Value['handle'];",
  );
});

test("type references retain the actual self-typed or scoped package owner", async (t) => {
  for (const [reference, name, file] of [
    ["typed-client/client", "typed-client", "client.d.ts"],
    ["@fixture/client/client", "@fixture/client", "client.d.ts"],
    ["@scope/ambient", "@types/scope__ambient", "index.d.ts"],
  ] as const) {
    const root = await project(
      t,
      `/// <reference types="${reference}" />\nexport type Value = EnvironmentFixture;`,
    );
    const dependency = join(root, "node_modules", name);
    await mkdir(dependency, { recursive: true });
    await writeFile(
      join(dependency, "package.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        type: "module",
        types: file,
        ...(file === "client.d.ts" && {
          exports: { "./client": { types: "./client.d.ts" } },
        }),
      }),
    );
    await writeFile(
      join(dependency, file),
      "declare global {interface EnvironmentFixture { value: string }} export {};",
    );
    await metadata(root, "devDependencies", name);
    const rejected = await check(root);
    assert.equal(rejected.passed, false, JSON.stringify(rejected));
    assert.ok(
      rejected.issues.some(
        (issue) =>
          issue.code === "UNDECLARED_DEPENDENCY" &&
          issue.message.includes(`'${name}'`),
      ),
      JSON.stringify(rejected),
    );
    await metadata(root, "dependencies", name);
    const built = await build(root);
    assert.equal(built.built, true, JSON.stringify(built));
    await consumer(
      t,
      root,
      { [name]: dependency },
      'const value: Value = {value:"ready"}; void value;',
    );
  }
});

test("reference-like literals and ordinary comments are not consumer dependencies", async (t) => {
  const root = await project(
    t,
    `/* /// <reference types="missing-block" /> */
// <reference types="missing-comment" />
export interface Value {
  quoted: '/// <reference types="missing-string" />';
  template: \`/// <reference types="missing-template" />\`;
}
/// <reference types="missing-after-statement" />
`,
  );
  await writeFile(
    join(root, "package.json"),
    '{"name":"@fixture/code","version":"1.0.0","type":"module"}',
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await writeFile(
    join(root, "src/main.ts"),
    'const broken: number = "text"; export default {kind:"code" as const,fn:()=>broken};',
  );
  const rejected = await check(root);
  assert.equal(rejected.passed, false);
  assert.equal(rejected.issues.length, 1, JSON.stringify(rejected));
  assert.equal(rejected.issues[0]?.code, "TS2322");
});

test("type references use the declared npm alias without requiring its original package name", async (t) => {
  const root = await project(
    t,
    '/// <reference types="typed-alias/client" />\nexport type Value = EnvironmentFixture;',
  );
  const dependency = join(root, "node_modules/typed-alias");
  await mkdir(dependency);
  await writeFile(
    join(dependency, "package.json"),
    JSON.stringify({
      name: "typed-client",
      version: "1.0.0",
      type: "module",
      exports: { "./client": { types: "./client.d.ts" } },
    }),
  );
  await writeFile(
    join(dependency, "client.d.ts"),
    "declare global {interface EnvironmentFixture { value: string }} export {};",
  );
  await metadata(root, "dependencies", "typed-client");
  const rejected = await check(root);
  assert.equal(rejected.passed, false, JSON.stringify(rejected));
  assert.ok(
    rejected.issues.some((issue) => issue.code === "UNDECLARED_DEPENDENCY"),
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "@fixture/code",
      version: "1.0.0",
      type: "module",
      dependencies: { "typed-alias": "npm:typed-client@1.0.0" },
    }),
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  await consumer(
    t,
    root,
    { "typed-alias": dependency },
    'const value: Value = {value:"ready"}; void value;',
  );
});

test("only delivered references require consumer dependencies, and missing references fail", async (t) => {
  const root = await project(t, "export type Value = string;");
  const require = createRequire(import.meta.url);
  await mkdir(join(root, "node_modules/@types"));
  await symlink(
    dirname(require.resolve("@types/node/package.json")),
    join(root, "node_modules/@types/node"),
  );
  await metadata(root, "devDependencies", "@types/node");
  const source = 'export default {kind:"code" as const,fn:()=>"ready"};';
  await writeFile(
    join(root, "src/main.ts"),
    `/// <reference types="node" />\n${source}`,
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  assert.doesNotMatch(
    await readFile(join(root, "dist/src/main.d.ts"), "utf8"),
    /reference/,
  );
  await writeFile(
    join(root, "src/main.ts"),
    `/// <reference types="node" preserve="true" />\n${source}`,
  );
  const rejected = await check(root);
  assert.equal(rejected.passed, false, JSON.stringify(rejected));
  assert.ok(
    rejected.issues.some(
      (issue) =>
        issue.code === "UNDECLARED_DEPENDENCY" && issue.file === "src/main.ts",
    ),
  );
  await writeFile(
    join(root, "src/main.ts"),
    `export type {Value} from "./types.js";${source}`,
  );
  await writeFile(
    join(root, "src/types.d.ts"),
    '/// <reference types="not-installed-anywhere" />\nexport type Value = string;',
  );
  const missing = await check(root);
  assert.equal(missing.passed, false, JSON.stringify(missing));
  assert.deepEqual(
    missing.issues.map((issue) => issue.code),
    ["MISSING_IMPORT"],
  );
});
