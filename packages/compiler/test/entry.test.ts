import assert from "node:assert/strict";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/source.ts";

async function sourceWithZod(t: TestContext) {
  const root = await fixture(t);
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  metadata.dependencies.zod = "^4.6.7";
  await writeFile(file, JSON.stringify(metadata));
  return root;
}

const imports = `
  import { agent, code, entry, workflow } from "@intloom/loom-sdk";
  import { z } from "zod";
  const increment = code({fn: (n: number) => n + 1});
`;

test("entry metadata follows the raw schema and checks field names even on untyped input hints", async (t) => {
  const root = await sourceWithZod(t);
  const file = join(root, "src/main.ts");
  const source = `${imports}
    const schema=z.object({count:z.string().transform(Number),mode:z.enum(["new","old"])});
    const description={fields:{count:{control:"text",label:"How many"},mode:{enumLabels:{new:"New task"}}}} as const;
    export default entry({component:increment,inputSchema:schema,inputHints:description,
      mapInput:({count})=>count,mapOutput:(value,{mode})=>({mode,value:value.toFixed()})});`;
  await writeFile(file, source);
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.ok("entries" in built.manifest);
  assert.equal(built.manifest.entries.main?.definition.mapOutput, true);
  assert.equal(
    built.manifest.entries.main?.definition.input.display?.fields?.count?.label,
    "How many",
  );
  for (const fields of [
    { missing: { label: "Absent" } },
    { mode: { enumLabels: { absent: "Absent" } } },
    { mode: { control: "file" } },
  ]) {
    await writeFile(
      file,
      source.replace(
        "inputHints:description",
        `inputHints:JSON.parse('${JSON.stringify({ fields })}')`,
      ),
    );
    const invalid = await check(root);
    assert.ok(
      !invalid.passed &&
        invalid.issues.some((x) => x.code === "INVALID_INPUT_DESCRIPTION"),
      JSON.stringify(invalid),
    );
  }
});

test("one exported entry binds the public schema and adapter without running them", async (t) => {
  const root = await sourceWithZod(t);
  for (const [kind, declaration] of [
    ["code", "entry({ inputSchema: schema, mapInput, component: increment })"],
    [
      "workflow",
      'entry({ component: workflow({inputSchema:z.string(),outputSchema:z.number()}).step("increment", increment, {input:mapInput}).build() })',
    ],
    [
      "agent",
      'entry({ inputSchema: schema, component: agent({ instructions: "Report" }), mapInput: async (text) => ({prompt:text}) })',
    ],
  ]) {
    await writeFile(
      join(root, "src/main.ts"),
      `${imports}
      const schema = z.string().transform(async (value) => {
        if(value) throw new Error("must not parse");
        return value.trim();
      });
      async function mapInput(text: string): Promise<number> {
        throw new Error("must not call " + text);
      }
      export default ${declaration};
    `,
    );
    const result = await build(root);
    assert.equal(result.built, true, JSON.stringify(result));
    assert.ok("entries" in result.manifest);
    assert.equal(result.manifest.entries.main?.entry.kind, kind);
    const target = { module: "./src/main.js", export: "default" };
    assert.deepEqual(result.manifest.entries.main?.inputSchema, target);
    assert.deepEqual(
      result.manifest.entries.main?.mapInput,
      kind === "workflow" ? undefined : target,
    );
    assert.equal(result.manifest.entries.main?.definition.input.kind, "custom");
  }
  await appendFile(
    join(root, "src/main.ts"),
    "\nexport const inputSchema = schema;",
  );
  const conflict = await check(root);
  assert.equal(conflict.passed, false);
  assert.ok(conflict.issues.some(({ code }) => code === "CONFLICTING_ENTRY"));
});

test("tsconfig options cannot relax the Workflow, adapter or nullable input contracts", async (t) => {
  const root = await sourceWithZod(t);
  const main = join(root, "src/main.ts");
  for (const override of [false, true]) {
    if (override) {
      await writeFile(
        join(root, "base.json"),
        JSON.stringify({
          compilerOptions: {
            noCheck: true,
            strictFunctionTypes: false,
            strictNullChecks: false,
            noImplicitAny: false,
          },
        }),
      );
      await writeFile(join(root, "tsconfig.json"), '{"extends":"./base.json"}');
    }
    for (const declaration of [
      'export default workflow({inputSchema:z.string(),outputSchema:z.number()}).step("first",increment).build();',
      'export default workflow({inputSchema:z.number(),outputSchema:z.string()}).step("one",increment).step("two",increment).build();',
      'export default workflow({inputSchema:z.number(),outputSchema:z.number()}).step("one",code({fn:() => 1}),{output:{ schema: z.string() }}).build();',
      "export const inputSchema = z.number().nullable(); export default increment;",
      'export const inputSchema = z.number(); export default agent({instructions:"Report"});',
      "export default entry({inputSchema:z.string(),component:increment,mapInput: async value => value.trim()});",
    ]) {
      await writeFile(main, imports + declaration);
      const result = await check(root);
      assert.equal(result.passed, false, declaration);
      assert.ok(
        result.issues.some(({ code }) => code.startsWith("TS")),
        JSON.stringify(result),
      );
    }
  }
  await appendFile(join(root, "loom.yaml"), "mapInput: ./src/main.ts#adapt\n");
  await writeFile(
    main,
    imports +
      `
    export function adapt(text: string) { return Promise.resolve(text.length); }
    export default workflow({inputSchema:z.string(),outputSchema:z.number()}).step("first",increment,{input:adapt}).build();`,
  );
  const result = await build(root);
  assert.equal(result.built, false, JSON.stringify(result));
  assert.ok(result.issues.some((issue) => issue.path?.includes("mapInput")));
});
