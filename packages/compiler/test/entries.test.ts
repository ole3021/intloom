import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build, check, inspect } from "../src/index.ts";
import { fixture } from "./fixtures/source.ts";

const yaml = `loomProtocol: "0.8"
name: Notes
usage: project
defaultEntry: query
entries:
  add:
    name: Save a note
    description: Append one note.
    entry: ./src/main.ts#add
    output:
      note: {type: markdown, path: note.md}
  summarize: ./src/main.ts#summarize
  query: ./src/search.mts
`;

test("inspection validates nested contracts and all call sites without replacing dist or executing callbacks", async (t) => {
  const root = await fixture(t, "agent");
  await writeFile(
    join(root, "loom.yaml"),
    `loomProtocol: "0.8"\nname: Review\nentries:\n  one: ./src/main.ts#one\n  batch: ./src/main.ts#batch\n`,
  );
  const file = join(root, "src/main.ts");
  const source = `import {workflow,entry} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    import {researcher} from "./assistant.ts";
    const text=z.string().regex(/\\\\S/);
    const review=workflow({inputSchema:text,outputSchema:z.string()})
      .step("check",researcher).build();
    export const one=entry({component:review});
    export const batch=workflow({inputSchema:z.array(text),outputSchema:z.array(z.string())})
      .forEach("docs",doc=>doc.step("first",review).repeat("passes",pass=>pass
        .step("second",review).map("copy",s=>{if(s)throw Error("runtime only");return s}),
        {max:2,until:()=>true})).build();`;
  await writeFile(file, source);
  const dist = join(root, "dist");
  await mkdir(dist);
  await writeFile(join(dist, "unrelated"), "keep");
  const result = await inspect(root);
  assert.ok(result.passed, JSON.stringify(result));
  assert.ok(!("defaultEntry" in result.manifest));
  const { batch, one } = result.manifest.entries;
  assert.deepEqual(batch?.definition.requiredPurposes, ["default"]);
  assert.deepEqual(Object.keys(batch?.tools?.steps ?? {}), [
    "docs.first.check",
    "docs.passes.second.check",
  ]);
  assert.equal(one?.definition.result?.schema.type, "string");
  assert.equal(batch?.definition.result?.schema.type, "array");
  assert.deepEqual(
    result.manifest.skills.map((skill) => skill.metadata.name),
    ["research"],
  );
  assert.deepEqual(await readdir(dist), ["unrelated"]);
  await writeFile(
    file,
    source.replace("const text=z.string()", "const text=z.string().trim()"),
  );
  const invalid = await inspect(root);
  assert.ok(!invalid.passed);
  assert.match(JSON.stringify(invalid.issues), /Unsupported Workflow schema/);
  assert.equal(await readFile(join(dist, "unrelated"), "utf8"), "keep");
  assert.ok(
    !(await readdir(root)).some((file) => file.startsWith(".intloom-prepare-")),
  );
});

test("a loop compiles labels, model requirements and control flow without running callbacks", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "loom.yaml"),
    `loomProtocol: "0.8"
name: Import
entry: ./src/main.ts
`,
  );
  const source = `import {agent,code,workflow} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    export default workflow({inputSchema:z.strictObject({}),outputSchema:z.number()}).step("load",code({fn:()=>["a","b"]}))
      .forEach("rows",flow=>flow
        .step("OCR",agent({instructions:"Extract",modelPurpose:"reasoning"}),{label:"Read"})
        .step("PDF",code({fn:(value:string)=>value.length}),{label:"Read"}),
        {label:"Import",map:(n)=>{if(n)throw Error("runtime only");return n;},initial:0,reduce:(a,n)=>a+n})
      .step("finish",code({fn:(n:number)=>n})).build();`;
  const path = join(root, "src/main.ts");
  await writeFile(path, source);
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  const main = result.manifest.entries.main;
  assert.ok(main);
  const loop = main.definition.steps?.[1];
  assert.ok(loop?.kind === "forEach");
  assert.deepEqual(loop, {
    name: "rows",
    kind: "forEach",
    steps: [
      {
        kind: "agent",
        name: "OCR",
        label: "Read",
        agent: { modelPurpose: "reasoning" },
      },
      { kind: "code", name: "PDF", label: "Read" },
    ],
    label: "Import",
    map: true,
    reduce: true,
  });
  assert.deepEqual(main.definition.requiredPurposes, ["reasoning"]);
  assert.equal(main.definition.result?.schema.type, "number");
  await writeFile(path, source.replace('"OCR"', '"rows"'));
  assert.deepEqual(await check(root), { passed: true });
  await writeFile(path, source.replace('"OCR"', '"load"'));
  const invalid = await check(root);
  assert.ok(!invalid.passed);
  assert.match(JSON.stringify(invalid.issues), /Duplicate step 'load'/);
});

test("loop routes stay in scope and callbacks are synchronous", async (t) => {
  const root = await fixture(t);
  const source = `import {code, workflow} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    const inc = code({fn:(n:number)=>n+1});
    const flow=workflow({inputSchema:z.number(),outputSchema:z.number()})
      .step("start", code({fn:():number=>0}), {route:{select:()=>"skip" as const,cases:{skip:"rounds"}}})
      .repeat("rounds", f=>f.step("inc",inc,{route:{select:()=>"done" as const,cases:{done:"[BREAK]"}}}),
        {max:2, until:n=>n>0, onLimit:"finish"})
      .step("finish",inc).build();
    export default flow;`;
  const path = join(root, "src/main.ts");
  await writeFile(path, source);
  assert.deepEqual(await check(root), { passed: true });
  for (const [from, to, issue] of [
    ['skip:"rounds"', 'skip:"inc"', /Workflow scope|never/],
    ['done:"[BREAK]"', 'done:"finish"', /Workflow scope|undefined/],
    ['skip:"rounds"', 'skip:"[CONTINUE]"', /Workflow scope|controls/],
    ['onLimit:"finish"', 'onLimit:"inc"', /Workflow scope|never/],
    ["until:n=>n>0", "until:(async ()=>true) as any", /synchronous function/],
  ] as const) {
    await writeFile(path, source.replace(from, to));
    const result = await check(root);
    assert.ok(!result.passed, to);
    assert.match(JSON.stringify(result.issues), issue);
  }
});

test("a removed default entry fails declaration validation in check, inspect and build", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "loom.yaml"),
    `loomProtocol: "0.8"
name: Notes
defaultEntry: query
entries:
  add: ./src/main.ts
`,
  );
  for (const operation of [check, inspect, build]) {
    const result = await operation(root);
    assert.ok("issues" in result);
    assert.equal(result.issues[0].code, "INVALID_DECLARATION");
    assert.equal(result.issues[0].file, "loom.yaml");
    assert.deepEqual(result.issues[0].path, ["defaultEntry"]);
  }
});

test("format 5 delivers every named export with its own schema, tools, models and outputs", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "loom.yaml"), yaml);
  await writeFile(
    join(root, "src/main.ts"),
    `
    import { code, agent, entry, workflow } from "@intloom/loom-sdk";
    import { z } from "@intloom/loom-sdk/zod";
    export const add = entry({
      inputSchema: z.strictObject({note:z.string()}),
      inputHints: {fields:{note:{label:"Note"}}},
      mapInput: ({note}) => note,
      component: code({async fn(content:string, ctx) {
        await ctx.fs.write({path:"note.md", content, deliver:true});
        return content;
      }}),
      mapOutput: text => text.length,
    });
    export const summarize = workflow({inputSchema:z.string(), outputSchema:z.string()}).step("draft",
      agent({instructions:"Prepare a summary", ask:true, modelPurpose:"reasoning"}),{
      input:{transform:()=>"Summarize"}
    }).build();
  `,
  );
  await writeFile(
    join(root, "src/search.mts"),
    `
    import { agent } from "@intloom/loom-sdk";
    export default agent({instructions:"Search", modelPurpose:"default"});
  `,
  );
  const result = await build(root);
  assert.ok(result.built, JSON.stringify(result));
  const manifest = result.manifest;
  assert.ok("entries" in manifest);
  assert.equal(manifest.defaultEntry, "query");
  assert.equal(manifest.artifact.formatVersion, 5);
  assert.ok(!("entry" in manifest));
  assert.deepEqual(manifest.permissions, ["input.read"]);
  assert.deepEqual(
    manifest.fileOperations?.map((x) => x.path),
    ["note.md"],
  );
  const { add, summarize, query } = manifest.entries;
  assert.equal(add?.name, "Save a note");
  assert.equal(add?.output.note?.type, "markdown");
  assert.equal(add?.definition.input.display?.fields?.note?.label, "Note");
  assert.equal(add?.definition.mapOutput, true);
  assert.equal(add?.mapInput?.export, "add");
  assert.deepEqual(summarize?.definition.requiredPurposes, ["reasoning"]);
  assert.equal(summarize?.tools?.steps?.draft?.[0]?.name, "askUser");
  assert.equal(query?.entry.kind, "agent");
  assert.equal(query?.entry.module, "./src/search.mjs");
  assert.deepEqual(query?.definition.requiredPurposes, ["default"]);
  assert.deepEqual(query?.output, {});
  const directory = result.outputDir;
  const metadata = JSON.parse(
    await readFile(join(directory, "package.json"), "utf8"),
  );
  const exposed = await import(
    pathToFileURL(join(directory, metadata.exports["."].import)).href
  );
  assert.deepEqual(Object.keys(exposed), ["add", "query", "summarize"]);
  assert.equal(exposed.add.kind, "entry");
  await writeFile(
    join(root, "loom.yaml"),
    yaml.replace("defaultEntry: query", "defaultEntry: add"),
  );
  const changed = await inspect(root);
  assert.ok(changed.passed, JSON.stringify(changed));
  assert.equal(changed.manifest.defaultEntry, "add");
  assert.deepEqual(changed.manifest.entries, manifest.entries);
  assert.deepEqual(changed.manifest.artifact.files, manifest.artifact.files);
  assert.notEqual(changed.manifest.artifact.buildId, manifest.artifact.buildId);
  const failure = yaml.replace("#summarize", "#missing");
  await writeFile(join(root, "loom.yaml"), failure);
  const invalid = await build(root);
  assert.ok(!invalid.built);
  assert.deepEqual(invalid.issues[0].path, ["entries", "summarize"]);
  assert.deepEqual(
    JSON.parse(await readFile(join(directory, "loom.json"), "utf8")),
    manifest,
  );
});

test("a single named entry keeps its ID; invalid keys, declarations and output owners fail at the entry", async (t) => {
  const root = await fixture(t, "agent");
  const source = `loomProtocol: "0.8"\nname: Search\nentries:\n  lookup:\n    entry: ./src/assistant.ts#researcher\n`;
  const file = join(root, "loom.yaml");
  await writeFile(file, source);
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.ok("entries" in built.manifest);
  assert.ok(!("defaultEntry" in built.manifest));
  assert.deepEqual(Object.keys(built.manifest.entries), ["lookup"]);
  assert.equal(built.manifest.skills.length, 1);
  for (const text of [
    `${source}    output: {note: {type: markdown, path: note.md}}\n`,
    `${source}  another: ./missing.ts\n`,
    source.replace("lookup", "a-b"),
    `${source}  lookup: ./src/main.ts\n`,
    `${source}entry: ./src/main.ts\n`,
  ]) {
    await writeFile(file, text);
    const result = await check(root);
    assert.ok(!result.passed, text);
    assert.ok(result.issues[0].file === "loom.yaml");
  }
});
