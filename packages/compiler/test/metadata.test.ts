import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check, inspect } from "../src/index.ts";
import { fixture } from "./fixtures/source.ts";

async function failures(dir: string) {
  const checked = await check(dir);
  assert.equal(checked.passed, false);
  assert.deepEqual(await build(dir), { built: false, issues: checked.issues });
  return checked.issues;
}

test("invalid arguments cannot select or replace the current source directory", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  const previous = process.cwd();
  process.chdir(root);
  try {
    for (const run of [check, inspect, build]) {
      // @ts-expect-error JavaScript callers may omit the required directory.
      const missing = await run();
      assert.ok("issues" in missing);
      assert.equal(missing.issues[0].code, "INVALID_PROJECT_DIR");
      for (const value of [null, {}, 42, "", "part\0/.."]) {
        // @ts-expect-error Exercise invalid JavaScript arguments.
        const result = await run(value);
        assert.ok("issues" in result);
        assert.equal(result.issues[0].code, "INVALID_PROJECT_DIR");
      }
      for (const options of [{}, { dryRun: true }]) {
        // @ts-expect-error No options object is supported, even an empty one.
        const result = await run(".", options);
        assert.ok("issues" in result);
        assert.equal(result.issues[0].code, "UNSUPPORTED_OPTIONS");
      }
    }
    assert.deepEqual(await readdir("dist"), ["previous"]);
    assert.equal(await readFile("dist/previous", "utf8"), "preserve");
  } finally {
    process.chdir(previous);
  }
});

test("source directory errors are distinct from unreadable declarations", async (t) => {
  const root = await fixture(t);
  for (const path of ["missing", "loom.yaml"]) {
    const issues = await failures(join(root, path));
    assert.equal(issues.length, 1);
    assert.equal(issues[0].code, "PROJECT_ERROR");
    assert.equal(issues[0].file, undefined);
    assert.ok(issues[0].suggestion);
  }
  await rm(join(root, "loom.yaml"));
  await rm(join(root, "package.json"));
  await mkdir(join(root, "package.json"));
  const issues = await failures(root);
  assert.deepEqual(
    issues.map(({ code, file }) => [code, file]),
    [
      ["PROJECT_ERROR", "loom.yaml"],
      ["PROJECT_ERROR", "package.json"],
    ],
  );
  assert.ok(issues.every((issue) => issue.suggestion));
});

test("a JSON parse error preserves Loom declaration errors and the previous build", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  await writeFile(
    join(root, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Fixture\nentry: src/main.ts\n',
  );
  await writeFile(join(root, "package.json"), '{\n  "name": "fixture",\n}');
  const issues = await failures(root);
  assert.equal(issues.length, 2);
  assert.equal(issues[0].file, "loom.yaml");
  assert.equal(issues[0].code, "INVALID_DECLARATION");
  assert.deepEqual(issues[0].path, ["entry"]);
  const json = issues[1];
  assert.ok(json);
  assert.equal(json.file, "package.json");
  assert.equal(json.code, "INVALID_JSON");
  assert.deepEqual([json.line, json.column], [3, 1]);
  assert.equal(await readFile(join(root, "dist/previous"), "utf8"), "preserve");
});

test("duplicate package keys identify every later occurrence before building", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const original = await readFile(file, "utf8");
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  await writeFile(
    file,
    [
      `${original.slice(0, -1)},`,
      '  "private": false,',
      '  "pri\\u0076ate": false,',
      '  "dependencies": {',
      '    "demo": "^1.0.0",',
      '    "demo": "^2.0.0"',
      "  },",
      '  "custom": [{"name":"first"}, {"name":"second","name":"second"}]',
      "}",
    ].join("\r\n"),
  );
  const issues = await failures(root);
  assert.ok(
    issues.every(
      (issue) =>
        issue.code === "DUPLICATE_JSON_KEY" && issue.file === "package.json",
    ),
  );
  assert.deepEqual(
    issues.map(({ path, line, column }) => [path, line, column]),
    [
      [["private"], 2, 3],
      [["private"], 3, 3],
      [["dependencies"], 4, 3],
      [["dependencies", "demo"], 6, 5],
      [["custom", 1, "name"], 8, 49],
    ],
  );
  assert.doesNotMatch(JSON.stringify(issues), /second|\^2\.0\.0/);
  assert.deepEqual(await readdir(join(root, "dist")), ["previous"]);
  assert.equal(await readFile(join(root, "dist/previous"), "utf8"), "preserve");
});

test("only keys in the same object conflict, including keys outside the package schema", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  metadata.custom = [{ name: "one" }, { name: "two", Name: "three" }];
  metadata.description = 'The text "name": is a string.';
  await writeFile(file, JSON.stringify(metadata));
  assert.deepEqual(await check(root), { passed: true });
  await writeFile(join(root, "loom.yaml"), "entry: *missing");
  await writeFile(file, '{"custom":{"__proto__":0,"__proto__":1}}');
  const issues = await failures(root);
  assert.deepEqual(
    issues.map(({ code, path }) => [code, path]),
    [
      ["INVALID_YAML", undefined],
      ["DUPLICATE_JSON_KEY", ["custom", "__proto__"]],
    ],
  );
});

test("package parsing still rejects comments, trailing commas and invalid JSON tokens", async (t) => {
  const root = await fixture(t);
  for (const text of [
    "{/* comment */}",
    '{"key":true,}',
    '{"x": [1,]}',
    '{"key": 01}',
    '{"key": "\\x31"}',
    "{}{}",
    "",
  ]) {
    await writeFile(join(root, "package.json"), text);
    const issues = await failures(root);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].code, "INVALID_JSON");
    assert.equal(issues[0].file, "package.json");
  }
});

test("the Loom name must install with npm and resolve to the package in Node", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  for (const [name, reason] of [
    ["events", /built-in/],
    ["path", /built-in/],
    ["node_modules", /npm/],
    ["favicon.ico", /npm/],
  ] as const) {
    await writeFile(file, JSON.stringify({ ...metadata, name }));
    const issues = await failures(root);
    assert.equal(issues.length, 1);
    const [issue] = issues;
    assert.equal(issue.code, "INVALID_DECLARATION");
    assert.equal(issue.file, "package.json");
    assert.deepEqual(issue.path, ["name"]);
    assert.match(issue.message, reason);
    assert.ok(issue.suggestion);
  }
  assert.equal(await readFile(join(root, "dist/previous"), "utf8"), "preserve");
  for (const name of ["@demo/events", "test"]) {
    await writeFile(file, JSON.stringify({ ...metadata, name }));
    const result = await build(root);
    assert.ok(result.built, JSON.stringify(result));
    assert.equal(result.manifest.package.name, name);
  }
});

test("Looms reject optional and peer metadata even when empty", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  const fields = [
    "optionalDependencies",
    "peerDependencies",
    "peerDependenciesMeta",
  ];
  for (const field of fields) metadata[field] = {};
  await writeFile(file, JSON.stringify(metadata));
  const issues = await failures(root);
  assert.deepEqual(
    issues.map((i) => i.path),
    fields.map((f) => [f]),
  );
  assert.ok(
    issues.every(
      (i) => i.code === "UNSUPPORTED_DEPENDENCY_FIELD" && i.suggestion,
    ),
  );
});

test("runtime subpaths and literal dynamic imports check the installed version and alias", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  await rm(join(root, "node_modules"));
  await mkdir(join(root, "node_modules"));
  await symlink(
    new URL("../node_modules/zod", import.meta.url),
    join(root, "node_modules/schema"),
    "junction",
  );
  await writeFile(
    join(root, "src/main.ts"),
    `export default {kind:"code" as const,async fn(){return (await import("schema/v4")).z.string().parse("ok")}};`,
  );
  for (const spec of ["npm:zod@^3", "npm:other@4.6.7", "npm:zod@4.6.6"]) {
    metadata.dependencies.schema = spec;
    await writeFile(file, JSON.stringify(metadata));
    const [issue] = await failures(root);
    assert.equal(issue.code, "DEPENDENCY_VERSION_MISMATCH");
    assert.deepEqual(issue.path, ["dependencies", "schema"]);
    assert.match(issue.message, /zod@4\.6\.7/);
  }
  metadata.dependencies.schema = "npm:zod@^4.6.7";
  await writeFile(file, JSON.stringify(metadata));
  assert.deepEqual(await check(root), { passed: true });
});

test("local dependencies are rejected in delivered dependencies", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  const sections = {
    dependencies: {
      workspace: "workspace:*",
      relative: "../sibling",
      absolute: "/opt/packages/lib",
      windows: "C:\\packages\\lib",
      archive: "lib-1.0.0.tgz",
      file: "file:../lib.tar.gz",
      git: "git+file:///tmp/lib.git",
      home: "~/packages/demo",
      link: "link:../demo",
      catalog: "catalog:shared",
      portal: "portal:../demo",
    },
  };
  await writeFile(file, JSON.stringify({ ...metadata, ...sections }));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  const issues = await failures(root);
  assert.deepEqual(
    issues.map(({ code, file, path }) => [code, file, path]),
    Object.entries(sections).flatMap(([field, entries]) =>
      Object.keys(entries).map((name) => [
        "LOCAL_DEPENDENCY",
        "package.json",
        [field, name],
      ]),
    ),
  );
  assert.equal(await readFile(join(root, "dist/previous"), "utf8"), "preserve");
});

test("invalid npm names and specifiers report field paths without echoing URLs", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  metadata.dependencies = {
    "bad name": "1.0.0",
    "": "1.0.0",
    version: "^oops",
    protocol: "unsupported://private-input/demo",
    alias: "npm:thing@npm:other",
  };
  await writeFile(file, JSON.stringify(metadata));
  const issues = await failures(root);
  assert.ok(
    issues.every(
      (issue) =>
        issue.code === "INVALID_DEPENDENCY" &&
        issue.file === "package.json" &&
        issue.suggestion,
    ),
  );
  assert.deepEqual(
    issues.map(({ path }) => path),
    [
      ["dependencies", "bad name"],
      ["dependencies", ""],
      ["dependencies", "version"],
      ["dependencies", "protocol"],
      ["dependencies", "alias"],
    ],
  );
  assert.doesNotMatch(JSON.stringify(issues), /private-input/);
});

test("portable npm specs survive unchanged and local author tools stay out of dist", async (t) => {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  Object.assign(metadata.dependencies, {
    range: "^2.0.0 || ^3.0.0",
    tag: "latest",
    alias: "npm:@fixture/demo@^1",
    tarball: "https://packages.example.org/demo.tgz",
    hosted: "owner/project#v1.0.0",
    remote: "git+https://example.org/owner/project.git#v1",
  });
  metadata.devDependencies = { helper: "workspace:*" };
  await writeFile(file, JSON.stringify(metadata));
  assert.deepEqual(await check(root), { passed: true });
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  const output = JSON.parse(
    await readFile(join(result.outputDir, "package.json"), "utf8"),
  );
  assert.deepEqual(output.dependencies, metadata.dependencies);
  assert.equal(output.devDependencies, undefined);
});

test("YAML parse and alias errors retain package diagnostics without parser excerpts", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "loom.yaml"), "name: first\nname: second\n");
  await writeFile(join(root, "package.json"), "private-input");
  const issues = await failures(root);
  assert.deepEqual(
    issues.map(({ code, file }) => [code, file]),
    [
      ["INVALID_YAML", "loom.yaml"],
      ["INVALID_JSON", "package.json"],
    ],
  );
  assert.deepEqual([issues[0].line, issues[0].column], [2, 1]);
  assert.doesNotMatch(JSON.stringify(issues), /private-input|name: second/);
  await writeFile(join(root, "loom.yaml"), "entry: *missing\n");
  await writeFile(join(root, "package.json"), "null");
  assert.deepEqual(
    (await failures(root)).map(({ code, file }) => [code, file]),
    [
      ["INVALID_YAML", "loom.yaml"],
      ["INVALID_DECLARATION", "package.json"],
    ],
  );
});

test("dist cannot supply a declared module or an indirect compile input", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "dist"));
  const original = await readFile(join(root, "src/main.ts"), "utf8");
  await writeFile(join(root, "dist/main.ts"), original);
  const yaml = join(root, "loom.yaml");
  const declaration = await readFile(yaml, "utf8");
  await writeFile(yaml, declaration.replace("./src/main.ts", "./dist/main.ts"));
  const [entry] = await failures(root);
  assert.equal(entry.code, "OUTPUT_AS_INPUT");
  assert.equal(entry.file, "loom.yaml");
  assert.deepEqual(entry.path, ["entry"]);
  assert.match(entry.message, /dist\/main.ts/);
  assert.ok(entry.suggestion);
  await writeFile(yaml, declaration);
  await writeFile(join(root, "dist/types.d.ts"), "export type Value = string;");
  await symlink(join(root, "dist"), join(root, "previous"), "junction");
  await writeFile(
    join(root, "src/main.ts"),
    `export type {Value} from "../previous/types.js";\n${original}`,
  );
  const [indirect] = await failures(root);
  assert.equal(indirect.code, "OUTPUT_AS_INPUT");
  assert.equal(indirect.file, join("previous", "types.d.ts"));
  assert.equal(await readFile(join(root, "dist/main.ts"), "utf8"), original);
  await mkdir(join(root, "src/dist"));
  await writeFile(
    join(root, "src/dist/types.ts"),
    "export type Value = string;",
  );
  await writeFile(
    join(root, "src/main.ts"),
    `export type {Value} from "./dist/types.js";\n${original}`,
  );
  assert.deepEqual(await check(root), { passed: true });
});

test("private JSON and module imports cannot enter the archive through source code or links", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  await writeFile(join(root, ".env.json"), '{"label":"private fixture"}');
  await mkdir(join(root, ".intloom"));
  await writeFile(
    join(root, ".intloom/settings.ts"),
    'export default {label:"private fixture"};',
  );
  await symlink(
    join(root, ".intloom/settings.ts"),
    join(root, "src/settings.ts"),
  );
  for (const [specifier, file] of [
    ['"../.env.json" with {type:"json"}', ".env.json"],
    ['"./settings.js"', "src/settings.ts"],
  ] as const) {
    await writeFile(
      join(root, "src/main.ts"),
      `import data from ${specifier}; export default {kind:"code" as const,fn:()=>data.label};`,
    );
    const [issue] = await failures(root);
    assert.equal(issue.code, "INVALID_RESOURCE");
    assert.equal(issue.file, file);
    assert.doesNotMatch(JSON.stringify(issue), /private fixture/);
    assert.equal(
      await readFile(join(root, "dist/previous"), "utf8"),
      "preserve",
    );
  }
});

test("linked local modules cannot deliver sources or JSON from outside the Loom", async (t) => {
  const root = await fixture(t);
  const other = await fixture(t);
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/previous"), "preserve");
  await writeFile(join(other, "src/data.json"), '{"label":"external fixture"}');
  await writeFile(
    join(other, "src/shared.ts"),
    'export default {label:"external fixture"};',
  );
  await symlink(join(other, "src/shared.ts"), join(root, "src/reader.ts"));
  await symlink(join(other, "src"), join(root, "src/shared"), "junction");
  for (const [specifier, file] of [
    ['"./shared/data.json" with {type:"json"}', "src/shared/data.json"],
    ['"./shared/shared.js"', "src/shared/shared.ts"],
    ['"./reader.js"', "src/reader.ts"],
  ] as const) {
    await writeFile(
      join(root, "src/main.ts"),
      `import data from ${specifier}; export default {kind:"code" as const,fn:()=>data.label};`,
    );
    const [issue] = await failures(root);
    assert.equal(issue.code, "EXTERNAL_MODULE");
    assert.equal(issue.file, file);
    assert.match(issue.suggestion ?? "", /dependency/);
    assert.ok(!JSON.stringify(issue).includes(other));
    assert.equal(
      await readFile(join(root, "dist/previous"), "utf8"),
      "preserve",
    );
  }
});

test("a linked source directory uses dependencies above its real root and preserves the caller's path", async (t) => {
  const root = await fixture(t);
  const workspace = join(root, "workspace");
  const sourceDir = join(workspace, "looms", "  source  ");
  await mkdir(sourceDir, { recursive: true });
  await rename(join(root, "node_modules"), join(workspace, "node_modules"));
  for (const name of ["src", "loom.yaml", "package.json"])
    await rename(join(root, name), join(sourceDir, name));
  const alias = join(root, "shortcut");
  await symlink(sourceDir, alias, "junction");
  assert.deepEqual(await check(alias), { passed: true });
  const result = await build(alias);
  assert.ok(result.built, JSON.stringify(result));
  assert.equal(result.outputDir, join(alias, "dist"));
  assert.deepEqual(
    JSON.parse(await readFile(join(sourceDir, "dist/loom.json"), "utf8")),
    result.manifest,
  );
  await writeFile(
    join(sourceDir, "src/main.ts"),
    "const value: string = 123;\n",
  );
  const issues = await failures(alias);
  assert.ok(
    issues.some(
      (issue) =>
        issue.code === "TS2322" && issue.file === join("src", "main.ts"),
    ),
  );
  await rm(join(sourceDir, "src/main.ts"));
  const [missing] = await failures(alias);
  assert.equal(missing.code, "MISSING_MODULE");
  assert.equal(missing.file, "loom.yaml");
  assert.match(missing.message, /\.\/src\/main\.ts/);
  assert.ok(!missing.message.includes("workspace"));
});
