import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { inspect } from "../../packages/compiler/dist/index.js";
import { fixture } from "../../packages/compiler/test/fixtures/source.ts";

test("the documented Workflow examples compile as public entries", async (t) => {
  const project = await fixture(t);
  const entries = {};
  for (const [group, page] of [
    "docs/develop/workflow",
    "docs/reference/workflow",
    "skills/loom-develop/references/agent",
    "skills/loom-develop/references/workflow",
  ].entries()) {
    const text = await readFile(
      new URL(`../../${page}.md`, import.meta.url),
      "utf8",
    );
    const examples = Array.from(
      text.matchAll(/^```ts\n([\s\S]*?)^```/gm),
      (match) => match[1],
    ).filter((source) => source.includes("export default workflow("));
    assert.ok(examples.length, page);
    for (const [index, source] of examples.entries()) {
      const id = `example${group}x${index}`;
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
    const { entry, definition } = result.manifest.entries[id];
    assert.equal(entry.kind, "workflow");
    assert.ok(definition.input.schema);
    assert.ok(definition.result.schema);
  }
});
