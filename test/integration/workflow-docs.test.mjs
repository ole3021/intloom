import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { inspect } from "../../packages/compiler/dist/index.js";
import { fixture } from "../../packages/compiler/test/fixtures/project.ts";

test("the documented Workflow examples compile as public entries", async (t) => {
  const project = await fixture(t);
  const entries = {};
  for (const page of [
    "develop/workflow",
    "reference/workflow",
    "loom-authoring/references/components",
  ]) {
    const text = await readFile(
      new URL(`../../docs/${page}.md`, import.meta.url),
      "utf8",
    );
    const examples = Array.from(
      text.matchAll(/^```ts\n([\s\S]*?)^```/gm),
      (match) => match[1],
    ).filter((source) => source.includes("export default workflow("));
    assert.ok(examples.length, page);
    for (const [index, source] of examples.entries()) {
      const id = page.split("/")[0].split("-")[0] + index;
      entries[id] = `./src/${id}.ts`;
      await writeFile(join(project, entries[id]), source);
    }
  }
  await writeFile(
    join(project, "loom.yaml"),
    JSON.stringify({
      loomProtocol: "0.8",
      name: "Workflow examples",
      permissions: ["storage.create"],
      entries,
    }),
  );
  const result = await inspect(project);
  assert.ok(result.passed, JSON.stringify(result.issues));
  for (const id of Object.keys(entries)) {
    const { entry, definition } = result.loomJson.entries[id];
    assert.equal(entry.kind, "workflow");
    assert.ok(definition.input.schema);
    assert.ok(definition.result.schema);
  }
});
