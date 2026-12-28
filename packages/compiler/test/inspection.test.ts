import assert from "node:assert/strict";
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { build, check } from "../src/index.ts";
import { enableNodeTypes, fixture } from "./fixtures/source.ts";

test("checking and building Loom definitions keeps the host search key out of module initialization", async (t) => {
  const root = await fixture(t);
  await enableNodeTypes(root);
  await appendFile(
    join(root, "src/main.ts"),
    '\nif ("TAVILY_API_KEY" in process.env) throw Error("unexpected host credential");',
  );
  const previous = process.env.TAVILY_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = previous;
  });
  process.env.TAVILY_API_KEY = "fixture-host-credential";
  const checked = await check(root);
  assert.ok(checked.passed, JSON.stringify(checked));
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.equal(process.env.TAVILY_API_KEY, "fixture-host-credential");
});

test("ordinary exports and unselected Agents do not select definitions or Skills", async (t) => {
  const root = await fixture(t, "agent");
  await appendFile(
    join(root, "src/assistant.ts"),
    `
    export const business = { kind:"code", text:"hello" };
    export const draft = agent({instructions:"Draft.", skills:["./skills/draft"]});
  `,
  );
  await mkdir(join(root, "skills/draft"));
  await writeFile(join(root, "skills/draft/private.txt"), "not a delivery");
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  assert.deepEqual(
    result.manifest.skills.map((s) => s.path),
    ["./skills/research"],
  );
  assert.deepEqual(await readdir(join(root, "dist/skills")), ["research"]);
  await writeFile(
    join(root, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Agent\nentry: ./src/assistant.ts#researcher\nagent: ./src/assistant.ts#draft\n',
  );
  const selected = await check(root);
  assert.ok(!selected.passed);
  assert.equal(selected.issues[0].code, "INVALID_SKILL");
});

const completed = `const final = await import(new URL("../loom.json",import.meta.url).href,{with:{type:"json"}}).then(()=>true,()=>false);`;

test("both loads protect staged content, including generated declarations and the manifest", async (t) => {
  const root = await fixture(t);
  await enableNodeTypes(root);
  const file = join(root, "src/main.ts");
  const source = await readFile(file, "utf8");
  assert.ok((await build(root)).built);
  const previous = await readFile(join(root, "dist/loom.json"), "utf8");
  for (const [phase, path] of [
    ["initial", "index.cache"],
    ["initial", "src/main.d.ts"],
    ["initial", "loom.json"],
    ["final", "loom.json"],
  ] as const) {
    await writeFile(
      file,
      `${source}${completed}
      if(final===${phase === "final"})process.getBuiltinModule("node:fs").writeFileSync("${path}","changed");`,
    );
    const result = await build(root);
    assert.ok(!result.built);
    assert.equal(
      result.issues[0].code,
      "UNSTABLE_ARTIFACT",
      JSON.stringify(result),
    );
    assert.equal(result.issues[0].file, path);
    assert.match(result.issues[0].message, new RegExp(phase));
    assert.equal(
      await readFile(join(root, "dist/loom.json"), "utf8"),
      previous,
    );
  }
});

test("each inspection requires its own result, normal exit and bounded diagnostics", async (t) => {
  const root = await fixture(t);
  await enableNodeTypes(root);
  const file = join(root, "src/main.ts");
  const source = await readFile(file, "utf8");
  for (const [behavior, expected] of [
    ["if(final)process.exit(0)", /final.*code 0/],
    ['process.kill(process.pid,"SIGTERM")', /initial.*SIGTERM/],
    [
      'console.log("not diagnostic");console.error("omitted"+"x".repeat(10000)+"tail");process.exitCode=7',
      /initial.*code 7.*truncated.*tail/s,
    ],
  ] as const) {
    await writeFile(file, `${source}${completed}\n${behavior};`);
    const result = await check(root);
    assert.ok(!result.passed);
    const issue = result.issues[0];
    assert.equal(issue.code, "DEFINITION_LOAD", JSON.stringify(result));
    assert.match(issue.message, expected);
    assert.doesNotMatch(issue.message, /not diagnostic|omitted/);
    assert.ok(issue.message.length < 8400);
  }
  assert.ok(
    !(await readdir(root)).some((name) => name.startsWith(".intloom-")),
  );
});
