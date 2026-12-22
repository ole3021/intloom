import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

const yaml = `schemaVersion: "0.7"
name: Notes
usage: project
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

test("format 3 delivers every named export with its own schema, tools, models and outputs", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "loom.yaml"), yaml);
  await writeFile(
    join(root, "src/main.ts"),
    `
    import { code, agent, entry, workflow } from "@intloom/loom-sdk";
    import { z } from "@intloom/loom-sdk/zod";
    export const add = entry({
      inputSchema: z.strictObject({note:z.string()}),
      inputDescription: {fields:{note:{label:"Note"}}},
      fromEntryInput: ({note}) => note,
      exec: code({async fn(content:string, ctx) {
        await ctx.fs.write({path:"note.md", content, deliver:true});
        return content;
      }}),
      toEntryOutput: text => text.length,
    });
    export const summarize = workflow().step("draft",{
      exec:agent({instructions:"Prepare a summary", ask:true, modelPurpose:"reasoning"}),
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
  const manifest = result.loomJson;
  assert.ok("entries" in manifest);
  assert.equal(manifest.artifact.formatVersion, 3);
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
  assert.equal(add?.definition.toEntryOutput, true);
  assert.equal(add?.fromEntryInput?.export, "add");
  assert.deepEqual(summarize?.definition.requiredModels, ["reasoning"]);
  assert.equal(summarize?.tools?.steps?.draft?.[0]?.name, "askUser");
  assert.equal(query?.entry.kind, "agent");
  assert.equal(query?.entry.module, "./src/search.mjs");
  assert.deepEqual(query?.definition.requiredModels, ["default"]);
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
  const source = `schemaVersion: "0.7"\nname: Search\nentries:\n  lookup:\n    entry: ./src/assistant.ts#researcher\n`;
  const file = join(root, "loom.yaml");
  await writeFile(file, source);
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.ok("entries" in built.loomJson);
  assert.deepEqual(Object.keys(built.loomJson.entries), ["lookup"]);
  assert.equal(built.loomJson.skills.length, 1);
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
