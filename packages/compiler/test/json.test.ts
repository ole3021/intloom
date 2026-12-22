import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { runProcess } from "../src/typescript/program.ts";
import { fixture } from "./fixtures/project.ts";

test("JSON data is portable in declarations; generated root metadata is reserved", async (t) => {
  const root = await fixture(t);
  const file = join(root, "src/main.ts");
  await writeFile(join(root, "src/settings.json"), '{"title":"ready"}');
  const value = `import cfg from "./settings.json" with {type:"json"};
    export default {kind:"code" as const,fn:()=>cfg.title};`;
  for (const type of [
    'import type Cfg from "./settings.json";export type Settings=typeof Cfg;',
    'export type Settings=typeof import("./settings.json");',
  ]) {
    await writeFile(file, value + type);
    assert.deepEqual(await check(root), { passed: true });
    const result = await build(root);
    assert.ok(result.built, JSON.stringify(result));
    assert.ok(
      result.loomJson.artifact.files.some(
        (f) => f.path === "src/settings.json",
      ),
    );
  }
  const previous = await readFile(join(root, "dist/loom.json"), "utf8");
  await writeFile(file, `${value}export type Settings=typeof cfg;`);
  const invalid = await check(root);
  assert.ok(
    !invalid.passed &&
      invalid.issues.some((issue) => issue.code.includes("1543")),
    JSON.stringify(invalid),
  );
  await writeFile(join(root, "loom.json"), '{"title":"input"}');
  for (const source of [
    'import meta from "../package.json" with {type:"json"}; export default {kind:"code" as const,fn:()=>meta.version};',
    'export default {kind:"code" as const,async fn(){return (await import("../loom.json",{with:{type:"json"}})).default.title}};',
  ]) {
    await writeFile(file, source);
    for (const result of [await check(root), await build(root)]) {
      assert.ok("issues" in result, JSON.stringify(result));
      assert.equal(result.issues[0].code, "RESERVED_IMPORT");
      assert.match(result.issues[0].suggestion ?? "", /settings.json/);
    }
    assert.equal(
      await readFile(join(root, "dist/loom.json"), "utf8"),
      previous,
    );
  }
});

test("literal dynamic JSON imports require valid attributes before the entry runs", async (t) => {
  const root = await fixture(t);
  const file = join(root, "src/main.ts");
  await writeFile(join(root, "src/settings.json"), '{"title":"ready"}');
  await writeFile(
    file,
    `export default {kind:"code" as const, async fn() {
      return (await import("./settings.json", {with:{type:"json"}})).default.title;
    }};`,
  );
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  const manifest = join(root, "dist/loom.json");
  const previous = await readFile(manifest, "utf8");
  for (const options of [
    "",
    ", {}",
    ", {with:{}}",
    ', {with:{type:"text"}}',
    ', {with:{type:"json", extra:"unknown"}}',
  ]) {
    await writeFile(
      file,
      `export default {kind:"code" as const, async fn() {
        return (await import("./settings.json"${options})).default.title;
      }};`,
    );
    for (const prepare of [check, build]) {
      const failed = await prepare(root);
      assert.ok("issues" in failed, JSON.stringify(failed));
      const [issue] = failed.issues;
      assert.equal(issue.code, "INVALID_IMPORT_ATTRIBUTES");
      assert.equal(issue.file, "src/main.ts");
      assert.match(issue.message, /settings\.json/);
      assert.match(issue.suggestion ?? "", /with:.*type: "json"/);
      assert.equal(await readFile(manifest, "utf8"), previous);
    }
  }
});

test("JSON imports accept literal attributes and leave runtime expressions to Node", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "src/settings.json"), '{"title":"ready"}');
  await writeFile(
    join(root, "src/main.ts"),
    `import data from "./settings.json" with {type:"json"};
    const options = {with:{type:"json"}};
    export default {kind:"code" as const, async fn() {
      const a = await import("./settings.json", { /* attributes */ "with": {"type":"json",}, });
      const b = await import("./settings.json", options);
      const c = await import("./settings.json", {with:{...options.with}});
      const d = await import("./settings.json", {with:{type:"js" + "on"}});
      return [data, a.default, b.default, c.default, d.default].map(x=>x.title);
    }};`,
  );
  assert.deepEqual(await check(root), { passed: true });
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  const invoked = await runProcess(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import entry from "./dist/src/main.js"; console.log(JSON.stringify(await entry.fn()));',
    ],
    root,
  );
  assert.equal(invoked.code, 0, invoked.output);
  assert.deepEqual(JSON.parse(invoked.output), Array(5).fill("ready"));
});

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
  assert.ok("entries" in agent.loomJson);
  assert.equal(agent.loomJson.entries.main?.entry.kind, "agent");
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
