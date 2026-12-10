import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  appendFile,
  cp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check, type CheckResult } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";
import { writeOutput } from "../src/write-output.ts";
import { runProcess } from "../src/typescript.ts";

test("a write failure after clearing dist leaves the old artifact removed", async (t) => {
  const root = await fixture(t);
  const output = join(root, "dist");
  await mkdir(output);
  await writeFile(join(output, "previous.txt"), "previous build");
  await assert.rejects(
    writeOutput(join(root, "missing-prepared-package"), output),
    { code: "ENOENT" },
  );
  assert.deepEqual(await readdir(output), []);
});

function checkIssues(result: CheckResult) {
  assert.equal(result.passed, false);
  return result.issues;
}

test("an author's noCheck cannot disable the public entry check", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "tsconfig.base.json"),
    JSON.stringify({ compilerOptions: { noCheck: true } }),
  );
  await writeFile(
    join(root, "tsconfig.json"),
    '{"extends":"./tsconfig.base.json"}',
  );
  await writeFile(
    join(root, "src/main.ts"),
    `import { code } from "@intloom/loom-sdk";
     export default code({ fn: (input: number) => input.toFixed() });`,
  );
  for (const prepare of [check, build]) {
    const result = await prepare(root);
    assert.ok("issues" in result, JSON.stringify(result));
    assert.ok(
      result.issues.some(
        (issue) =>
          issue.code === "TS2322" &&
          issue.file === "loom.yaml" &&
          issue.path?.[0] === "entry",
      ),
    );
  }
});

test("check leaves formal output untouched, build replaces it, and failed builds preserve the last success", async (t) => {
  const root = await fixture(t);
  const first = await check(root);
  assert.equal(first.passed, true, JSON.stringify(first));
  assert.equal((await readdir(root)).includes("dist"), false);
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  const manifestFile = join(root, "dist/loom.json");
  const original = await readFile(manifestFile, "utf8");
  assert.equal(JSON.parse(original).usage, "standalone");
  await writeFile(join(root, "dist/old.txt"), "stale artifact");
  assert.equal((await check(root)).passed, true);
  assert.equal(
    await readFile(join(root, "dist/old.txt"), "utf8"),
    "stale artifact",
  );
  assert.equal((await build(root)).built, true);
  assert.equal((await readdir(join(root, "dist"))).includes("old.txt"), false);
  await writeFile(
    join(root, "src/main.ts"),
    "export default async (input: number) => input;",
  );
  const failed = await build(root);
  assert.equal(failed.built, false);
  assert.ok(failed.issues.some((item) => item.code.startsWith("TS")));
  assert.ok(failed.issues.every((item) => item.file === "loom.yaml"));
  assert.equal(await readFile(manifestFile, "utf8"), original);
  assert.equal(
    (await readdir(root)).some((name) => name.startsWith(".intloom-prepare-")),
    false,
  );
});

test("inherited TypeScript output directories never receive files during preparation", async (t) => {
  const root = await fixture(t);
  const dist = join(root, "dist");
  const entry = join(root, "src/main.ts");
  const source =
    'export type Value = "old"; export default {kind:"code" as const, fn:()=>"ready"};';
  await writeFile(entry, source);
  assert.equal((await build(root)).built, true);

  async function snapshot() {
    const files = await readdir(dist, { recursive: true, withFileTypes: true });
    const contents = new Map<string, Buffer>();
    for (const file of files) {
      if (!file.isFile()) continue;
      const path = join(file.parentPath, file.name);
      contents.set(path, await readFile(path));
    }
    return contents;
  }
  const previous = await snapshot();
  await writeFile(
    join(root, "tsconfig.base.json"),
    JSON.stringify({
      compilerOptions: { outDir: "./author-js", declarationDir: "./dist" },
    }),
  );
  await writeFile(
    join(root, "tsconfig.json"),
    '{"extends":"./tsconfig.base.json"}',
  );
  const changed = source.replace('"old"', '"new"');
  await writeFile(entry, changed);
  assert.deepEqual(await check(root), { passed: true });
  assert.deepEqual(await snapshot(), previous);

  await writeFile(entry, `${changed}\nthrow new Error("Fails after emit");`);
  for (const prepare of [check, build]) {
    const failed = await prepare(root);
    assert.ok("issues" in failed, JSON.stringify(failed));
    assert.equal(failed.issues[0].code, "DEFINITION_LOAD");
    assert.deepEqual(await snapshot(), previous);
  }
  await writeFile(entry, changed);
  const built = await build(root);
  assert.ok(built.built, JSON.stringify(built));
  assert.equal(built.outputDir, dist);
  assert.match(await readFile(join(dist, "src/main.d.ts"), "utf8"), /"new"/);
  assert.ok(!(await readdir(root)).includes("author-js"));
});

test("project usage is preserved in the compiled manifest and invalid usage is diagnosed", async (t) => {
  const root = await fixture(t);
  const file = join(root, "loom.yaml");
  const source = await readFile(file, "utf8");
  await writeFile(file, `${source.trimEnd()}\nusage: project\n`);
  const result = await build(root);
  assert.equal(result.built, true, JSON.stringify(result));
  assert.equal(
    JSON.parse(await readFile(join(root, "dist/loom.json"), "utf8")).usage,
    "project",
  );
  await writeFile(file, `${source.trimEnd()}\nusage: both\n`);
  const invalid = await check(root);
  assert.equal(invalid.passed, false);
  assert.ok(
    invalid.issues.some(
      (item) =>
        item.code === "INVALID_DECLARATION" && item.path?.[0] === "usage",
    ),
  );
});

test("package adapters are separate compile roots checked for callability, not business compatibility", async (t) => {
  const root = await fixture(t);
  await appendFile(
    join(root, "loom.yaml"),
    "fromEntryInput: ./src/adapter.mts#adapt\n",
  );
  const adapter = join(root, "src/adapter.mts");
  await writeFile(adapter, "export const adapt = 1;");
  assert.ok(
    checkIssues(await check(root)).some(
      (issue) => issue.path?.[0] === "fromEntryInput",
    ),
  );
  await writeFile(
    adapter,
    "export function adapt(this: { key: string }) { return this.key; }",
  );
  assert.ok(
    checkIssues(await check(root)).some(
      (issue) => issue.path?.[0] === "fromEntryInput",
    ),
  );
  await writeFile(
    join(root, "src/main.ts"),
    `import {code} from "@intloom/loom-sdk"; export default code({fn: (input: number) => input.toFixed()});`,
  );
  await writeFile(
    adapter,
    `export function adapt(_input: string): boolean {throw new Error("must not invoke");}`,
  );
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  assert.deepEqual(built.loomJson.fromEntryInput, {
    module: "./src/adapter.mjs",
    export: "adapt",
  });
});

test("Compiler emits tool parameters for every Agent Step and supplies an empty object schema", async (t) => {
  const root = await fixture(t, "workflow");
  const script = join(root, "src/report.ts");
  const source = `
    import { agent, code, workflow, type LoomInput } from "@intloom/loom-sdk";
    import { loomInputSchema } from "@intloom/loom-sdk/framework";
    const worker = agent({ instructions: "Work.", tools: [
      code({ name: "ready", description: "Check readiness.", fn() { throw new Error("must not invoke"); } }),
      code({ name: "explain", description: "Read a prompt.", inputSchema: loomInputSchema, fn(input: LoomInput) { return input.prompt; } }),
    ] });
    export default workflow().step("first",{exec:worker,input:{transform:()=>"First"}}).step("second",{exec:worker,input:{transform:()=>"Second"}}).build();
  `;
  await writeFile(script, source);
  const built = await build(root);
  assert.equal(built.built, true, JSON.stringify(built));
  if (!built.built) return;
  const steps = built.loomJson.tools?.steps;
  assert.deepEqual(steps?.first?.[0], {
    name: "ready",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  });
  assert.equal(steps?.first?.[1]?.name, "explain");
  assert.ok(steps?.first?.[1]?.parameters.properties);
  assert.deepEqual(steps?.first, steps?.second);

  await writeFile(
    script,
    source
      .replace("import { loomInputSchema", "import { absolutePathSchema")
      .replace(
        "inputSchema: loomInputSchema, fn(input: LoomInput) { return input.prompt; }",
        "inputSchema: absolutePathSchema, fn(input: string) { return input; }",
      ),
  );
  const invalid = await check(root);
  assert.equal(invalid.passed, false);
  assert.ok(
    invalid.issues.some(
      (item) =>
        item.code === "INVALID_TOOL_INPUT" && item.path?.includes("explain"),
    ),
  );
});

test("fresh inspection sees changed transitive definitions and never executes callbacks", async (t) => {
  const root = await fixture(t);
  const yaml = await readFile(join(root, "loom.yaml"), "utf8");
  await writeFile(
    join(root, "loom.yaml"),
    yaml.replace("./src/main.ts", "./src/main.ts#default"),
  );
  await writeFile(
    join(root, "src/main.ts"),
    'export { default } from "./agent.ts";',
  );
  const agentFile = join(root, "src/agent.ts");
  await writeFile(
    agentFile,
    'import { agent } from "@intloom/loom-sdk"; export default agent({ instructions: async () => { throw new Error("must not invoke"); } });',
  );
  assert.equal((await check(root)).passed, true);
  await writeFile(
    agentFile,
    'import { agent } from "@intloom/loom-sdk"; export default agent({ instructions: "" });',
  );
  const invalid = await check(root);
  assert.equal(invalid.passed, false);
  assert.ok(invalid.issues.some((item) => item.code === "INVALID_DEFINITION"));
  await writeFile(
    agentFile,
    'throw new Error("top-level failure"); export default { kind: "code" as const, fn: () => {} };',
  );
  const load = await check(root);
  assert.equal(load.passed, false);
  assert.ok(
    load.issues.some(
      (item) =>
        item.code === "DEFINITION_LOAD" &&
        item.message.includes("top-level failure"),
    ),
  );
});

test("Agent and Workflow fixtures build executable definitions and complete Skill trees", async (t) => {
  for (const name of ["agent", "workflow"] as const) {
    const root = await fixture(t, name);
    const result = await build(root);
    assert.equal(result.built, true, JSON.stringify(result));
    if (!result.built) return;
    assert.equal(result.loomJson.entry.kind, name);
    const metadata = JSON.parse(
      await readFile(join(root, "dist/package.json"), "utf8"),
    );
    assert.equal(metadata.loom, "./loom.json");
    assert.equal(metadata.devDependencies, undefined);
    if (name === "agent") {
      assert.equal(result.loomJson.skills[0]?.metadata.name, "research");
      assert.match(
        await readFile(
          join(root, "dist/skills/research/references/evidence.md"),
          "utf8",
        ),
        /Attribute/,
      );
      assert.match(
        await readFile(join(root, "dist/assets/report-template.md"), "utf8"),
        /Sources/,
      );
    }
  }
});

test("invalid references, resources, Skills, platform tools and Workflow targets have diagnostics", async (t) => {
  const root = await fixture(t, "agent");
  const yamlFile = join(root, "loom.yaml");
  const yaml = await readFile(yamlFile, "utf8");
  await writeFile(
    yamlFile,
    yaml.replace("./src/assistant.ts#researcher", "./src/missing.ts"),
  );
  assert.ok(
    checkIssues(await check(root)).some(
      (item) => item.code === "MISSING_MODULE",
    ),
  );
  await writeFile(
    yamlFile,
    yaml.replace("./assets/report-template.md", "./assets/missing.md"),
  );
  assert.ok(
    checkIssues(await check(root)).some(
      (item) => item.code === "MISSING_RESOURCE",
    ),
  );
  await writeFile(yamlFile, yaml);
  const skillFile = join(root, "skills/research/SKILL.md");
  const skill = await readFile(skillFile, "utf8");
  await writeFile(skillFile, skill.replace("name: research", "name: other"));
  assert.ok(
    checkIssues(await check(root)).some(
      (item) => item.code === "INVALID_SKILL",
    ),
  );
  await writeFile(skillFile, skill);
  const source = join(root, "src/assistant.ts");
  await writeFile(
    source,
    (await readFile(source, "utf8")).replace(
      'name: "read"',
      'name: "startRun"',
    ),
  );
  assert.ok(
    checkIssues(await check(root)).some(
      (item) => item.code === "PLATFORM_TOOL_CONFLICT",
    ),
  );
  await writeFile(
    source,
    `import { agent } from "@intloom/loom-sdk";
    export const researcher = agent({ instructions: "Research", tools: [{ kind:"code", name: "summarize", description: " ", fn: () => "summary" }] });`,
  );
  assert.ok(
    checkIssues(await check(root)).some(
      (item) =>
        item.code === "INVALID_DEFINITION" &&
        item.path?.includes("description"),
    ),
  );
  const flow = await fixture(t, "workflow");
  const flowFile = join(flow, "src/report.ts");
  await writeFile(
    flowFile,
    (await readFile(flowFile, "utf8")).replace(
      'publish: "save"',
      'publish: "draft"',
    ),
  );
  assert.ok(
    checkIssues(await check(flow)).some((item) =>
      item.message.includes("later step"),
    ),
  );
});

test("the compiler rejects undeclared runtime dependencies and replaces unrelated previous output", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "src/main.ts"),
    'import { z } from "zod"; export default { kind: "code" as const, fn: () => { z.string().parse("ok"); } };',
  );
  assert.ok(
    checkIssues(await check(root)).some(
      (item) => item.code === "UNDECLARED_DEPENDENCY",
    ),
  );
  await writeFile(
    join(root, "src/main.ts"),
    'export default { kind: "code" as const, fn: () => {} };',
  );
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/user.txt"), "keep");
  const replacement = await build(root);
  assert.equal(replacement.built, true);
  assert.equal((await readdir(join(root, "dist"))).includes("user.txt"), false);
  assert.deepEqual(
    replacement.loomJson,
    JSON.parse(await readFile(join(root, "dist/loom.json"), "utf8")),
  );
});

test("Compiler uses its own SDK contracts when the Loom has no SDK imports", async (t) => {
  const root = await fixture(t);
  const metadataPath = join(root, "package.json");
  const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
  delete metadata.dependencies;
  await writeFile(metadataPath, JSON.stringify(metadata));
  await rm(join(root, "node_modules"));
  await writeFile(
    join(root, "src/main.ts"),
    'export default { kind: "code" as const, fn: () => "ready" };',
  );
  const result = await build(root);
  assert.equal(result.built, true, JSON.stringify(result));
  assert.equal(
    JSON.parse(await readFile(join(root, "dist/package.json"), "utf8"))
      .dependencies,
    undefined,
  );
});

test("public declaration imports require consumer dependencies even without runtime imports", async (t) => {
  const root = await fixture(t);
  const metadataPath = join(root, "package.json");
  const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
  metadata.devDependencies = metadata.dependencies;
  delete metadata.dependencies;
  await writeFile(metadataPath, JSON.stringify(metadata));
  await writeFile(
    join(root, "src/types.d.ts"),
    'export type Context = import("@intloom/loom-sdk").CodeContext;',
  );
  for (const source of [
    `import type { CodeContext, LoomInput } from "@intloom/loom-sdk";
    export default { kind: "code" as const, fn: (_input: LoomInput, context: CodeContext) => context.loom.version };`,
    `export type Context = import("@intloom/loom-sdk").CodeContext;
    export default { kind: "code" as const, fn: () => "ready" };`,
    `export type { CodeContext } from "@intloom/loom-sdk";
    export default { kind: "code" as const, fn: () => "ready" };`,
    `import type SDK = require("@intloom/loom-sdk");
    export default { kind: "code" as const, fn: (_input: SDK.LoomInput, context: SDK.CodeContext) => context.loom.version };`,
    `export type Label = \`\${number}import("not-a-dependency")\`;\nexport type Context = import("@intloom/loom-sdk").CodeContext;\nexport default { kind: "code" as const, fn: () => "ready" };`,
    `export type { Context } from "./types.d.ts";
    export default { kind: "code" as const, fn: () => "ready" };`,
  ]) {
    await writeFile(join(root, "src/main.ts"), source);
    const result = await check(root);
    assert.equal(result.passed, false);
    assert.ok(
      result.issues.some(
        (issue) =>
          issue.code === "UNDECLARED_DEPENDENCY" &&
          issue.message.includes("@intloom/loom-sdk"),
      ),
    );
  }
  metadata.dependencies = metadata.devDependencies;
  await writeFile(metadataPath, JSON.stringify(metadata));
  assert.deepEqual(await check(root), { passed: true });

  delete metadata.dependencies;
  await writeFile(metadataPath, JSON.stringify(metadata));
  await writeFile(
    join(root, "src/main.ts"),
    `import type { LoomInput } from "@intloom/loom-sdk";
    const input: LoomInput = {};
    export default { kind: "code" as const, fn: () => input.prompt ?? "ready" };\n` +
      `export type Label = \`\${number}import("not-a-dependency")\`;`,
  );
  assert.deepEqual(await check(root), { passed: true });
});

test("local type declarations are available in the delivered package", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "src/types.d.ts"),
    'import type { Text } from "./detail.d.mts"; export interface Request { prompt?: Text | undefined; }',
  );
  await writeFile(join(root, "src/detail.d.mts"), "export type Text = string;");
  await writeFile(
    join(root, "src/unused.d.ts"),
    "export interface NotReferenced { note: string; }",
  );
  await writeFile(
    join(root, "src/main.ts"),
    `import type { Request } from "./types.d.ts";
    export default { kind: "code" as const, fn: (input: Request) => input.prompt ?? "ready" };`,
  );
  const result = await build(root);
  assert.equal(result.built, true, JSON.stringify(result));
  assert.match(
    await readFile(join(root, "dist/src/types.d.ts"), "utf8"),
    /interface Request/,
  );
  assert.equal(
    (await readdir(join(root, "dist/src"))).includes("unused.d.ts"),
    false,
  );

  const consumer = await mkdtemp(
    join(tmpdir(), "intloom-declaration-consumer-"),
  );
  t.after(() => rm(consumer, { recursive: true, force: true }));
  await cp(join(root, "dist"), join(consumer, "node_modules/@fixture/code"), {
    recursive: true,
  });
  await rm(join(root, "src"), { recursive: true });
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  await writeFile(
    join(consumer, "consume.ts"),
    'import entry from "@fixture/code"; const result: string = entry.fn({ prompt: "Ada" }); void result;',
  );
  const checked = await runProcess(
    process.execPath,
    [
      fileURLToPath(
        new URL("../node_modules/typescript/bin/tsc", import.meta.url),
      ),
      "--noEmit",
      "--strict",
      "--module",
      "NodeNext",
      "--target",
      "ES2022",
      "consume.ts",
    ],
    consumer,
  );
  assert.equal(checked.code, 0, checked.output);
});

test("local declaration collection retains resource privacy diagnostics", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, ".design-notes"));
  await writeFile(
    join(root, ".design-notes/types.d.ts"),
    "export interface Request { prompt?: string | undefined; }",
  );
  await writeFile(
    join(root, "src/main.ts"),
    `import type { Request } from "../.design-notes/types.d.ts";
    export default { kind: "code" as const, fn: (input: Request) => input.prompt ?? "ready" };`,
  );
  const result = await check(root);
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, "INVALID_RESOURCE");
  assert.equal(result.issues[0].file, ".design-notes/types.d.ts");
});

test("JavaScript sidecars preserve the author's declarations over inferred output", async (t) => {
  for (const [extension, declaration] of [
    ["js", "d.ts"],
    ["mjs", "d.mts"],
  ]) {
    const root = await fixture(t);
    await rm(join(root, "src/main.ts"));
    await writeFile(
      join(root, "loom.yaml"),
      `schemaVersion: "0.6"\nname: JavaScript fixture\nentry: ./src/main.${extension}\n`,
    );
    await writeFile(
      join(root, `src/main.${extension}`),
      `/** @type {"code"} */ const kind = "code";
      export default { kind, /** @returns {{status: string}} */ fn: () => ({status: "ready"}) };`,
    );
    const inferred = await build(root);
    assert.equal(inferred.built, true, JSON.stringify(inferred));
    assert.match(
      await readFile(join(root, `dist/src/main.${declaration}`), "utf8"),
      /status: string/,
    );
    const authored = `export interface Ready { readonly status: "ready"; }
    declare const entry: { readonly kind: "code"; readonly fn: () => Ready };
    export default entry;`;
    await writeFile(join(root, `src/main.${declaration}`), authored);
    const result = await build(root);
    assert.equal(result.built, true, JSON.stringify(result));
    assert.equal(
      await readFile(join(root, `dist/src/main.${declaration}`), "utf8"),
      authored,
    );

    const consumer = await mkdtemp(join(tmpdir(), "intloom-js-consumer-"));
    t.after(() => rm(consumer, { recursive: true, force: true }));
    await cp(join(root, "dist"), join(consumer, "node_modules/@fixture/code"), {
      recursive: true,
    });
    await rm(join(root, "src"), { recursive: true });
    await writeFile(join(consumer, "package.json"), '{"type":"module"}');
    await writeFile(
      join(consumer, "consume.ts"),
      'import entry, { type Ready } from "@fixture/code"; const result: Ready = entry.fn(); const status: "ready" = result.status; void status;',
    );
    const checked = await runProcess(
      process.execPath,
      [
        fileURLToPath(
          new URL("../node_modules/typescript/bin/tsc", import.meta.url),
        ),
        "--noEmit",
        "--strict",
        "--module",
        "NodeNext",
        "--target",
        "ES2022",
        "consume.ts",
      ],
      consumer,
    );
    assert.equal(checked.code, 0, checked.output);
  }
});

test("the declared schema is a compile root and the final pass freshly loads the completed package", async (t) => {
  const root = await fixture(t);
  const metadataPath = join(root, "package.json");
  const source = JSON.parse(await readFile(metadataPath, "utf8"));
  source.dependencies.zod = "^4.6.7";
  await writeFile(metadataPath, JSON.stringify(source));
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        types: ["node"],
        typeRoots: [
          fileURLToPath(
            new URL("../../../node_modules/@types", import.meta.url),
          ),
        ],
      },
    }),
  );
  await appendFile(join(root, "loom.yaml"), "resources: [./README.md]\n");
  await writeFile(join(root, "README.md"), "User introduction.");
  await writeFile(join(root, "LICENSE"), "Fixture license.");
  await writeFile(
    join(root, "src/input.mts"),
    `import { z } from "zod";
    export default z.string().refine(async () => { throw new Error("must not parse"); }).transform(Number);`,
  );
  await writeFile(
    join(root, "src/main.ts"),
    `export {default as inputSchema} from "./input.mts";
    const scope = globalThis as typeof globalThis & { fixtureInspected?: boolean };
    if (scope.fixtureInspected) throw new Error("inspection process was reused");
    scope.fixtureInspected = true;
    const metadata = (await import(new URL("../package.json", import.meta.url).href, { with: { type: "json" } })).default;
    if (metadata.exports["."].import !== "./src/main.js") throw new Error("wrong staged metadata");
    const completed = await import(new URL("../loom.json", import.meta.url).href, { with: { type: "json" } }).then(() => true, () => false);
    export default { kind: "code" as const, fn: (input: number) => { throw new Error(String(input)); } };`,
  );
  const result = await build(root);
  assert.equal(result.built, true, JSON.stringify(result));
  assert.deepEqual(result.loomJson.inputSchema, {
    module: "./src/main.js",
    export: "inputSchema",
  });
  assert.deepEqual(result.loomJson.resources, ["./LICENSE", "./README.md"]);
  assert.match(
    await readFile(join(result.outputDir, "src/input.d.mts"), "utf8"),
    /export default/,
  );
  const map = JSON.parse(
    await readFile(join(result.outputDir, "src/main.js.map"), "utf8"),
  );
  assert.match(map.sourcesContent[0], /throw new Error/);
  assert.deepEqual(map.sources, ["../../src/main.ts"]);
  const output = JSON.parse(
    await readFile(join(result.outputDir, "package.json"), "utf8"),
  );
  assert.equal(output.private, true);
  assert.deepEqual(output.keywords, ["fixture"]);
  assert.equal(output.publishConfig, undefined);
  assert.equal(output.scripts, undefined);
  const original = await readFile(
    join(result.outputDir, "src/main.js"),
    "utf8",
  );
  await appendFile(
    join(root, "src/main.ts"),
    '\nif (completed) throw new Error("final fixture failure");',
  );
  const failed = await build(root);
  assert.equal(failed.built, false);
  assert.ok(
    failed.issues.some(
      (item) =>
        item.code === "DEFINITION_LOAD" &&
        /final fixture failure/.test(item.message),
    ),
  );
  assert.equal(
    await readFile(join(result.outputDir, "src/main.js"), "utf8"),
    original,
  );

  await writeFile(
    join(root, "src/main.ts"),
    'export default { kind: "code" as const, fn: (input: string) => input };',
  );
  const mismatch = await check(root);
  assert.equal(mismatch.passed, false);
  assert.ok(
    mismatch.issues.some(
      (item) => item.code.startsWith("TS") && item.path?.[0] === "entry",
    ),
  );
});

test("declared capabilities are published and unmanaged built-ins fail before module load", async (t) => {
  const root = await fixture(t);
  await appendFile(join(root, "loom.yaml"), "permissions: [storage.create]\n");
  const result = await build(root);
  assert.equal(result.built, true);
  assert.deepEqual(result.loomJson.permissions, [
    "input.read",
    "storage.create",
  ]);
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        types: ["node"],
        typeRoots: [
          fileURLToPath(
            new URL("../../../node_modules/@types", import.meta.url),
          ),
        ],
      },
    }),
  );
  await writeFile(
    join(root, "src/main.ts"),
    'import {readFile} from "node:fs"; throw new Error("must not load"); export default { kind: "code" as const, fn() { void readFile; } };',
  );
  const blocked = await check(root);
  assert.equal(blocked.passed, false);
  assert.deepEqual(
    blocked.issues.map(({ code }) => code),
    ["UNMANAGED_CAPABILITY"],
  );
  assert.equal(blocked.issues[0].file, "src/main.ts");
});
