import assert from "node:assert/strict";
import {
  mkdir,
  appendFile,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";
import { fixture } from "./fixtures/project.ts";

test("check leaves formal output untouched, build replaces it, and failed builds preserve the last success", async (t) => {
  const root = await fixture(t);
  const first = await check({ projectDir: root });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal((await readdir(root)).includes("dist"), false);
  const built = await build({ projectDir: root });
  assert.equal(built.ok, true, JSON.stringify(built));
  const manifestFile = join(root, "dist/loom.json");
  const original = await readFile(manifestFile, "utf8");
  assert.equal(JSON.parse(original).usage, "standalone");
  await writeFile(join(root, "dist/old.txt"), "stale artifact");
  assert.equal((await check({ projectDir: root })).ok, true);
  assert.equal(
    await readFile(join(root, "dist/old.txt"), "utf8"),
    "stale artifact",
  );
  assert.equal((await build({ projectDir: root })).ok, true);
  assert.equal((await readdir(join(root, "dist"))).includes("old.txt"), false);
  await writeFile(
    join(root, "src/main.ts"),
    "export default async (input: number) => input;",
  );
  const failed = await build({ projectDir: root });
  assert.equal(failed.ok, false);
  assert.ok(failed.diagnostics.some((item) => item.code.startsWith("TS")));
  assert.equal(await readFile(manifestFile, "utf8"), original);
  assert.equal(
    (await readdir(root)).some((name) => name.startsWith(".intloom-prepare-")),
    false,
  );
});

test("project usage is preserved in the compiled manifest and invalid usage is diagnosed", async (t) => {
  const root = await fixture(t);
  const file = join(root, "loom.yaml");
  const source = await readFile(file, "utf8");
  await writeFile(file, `${source.trimEnd()}\nusage: project\n`);
  const result = await build({ projectDir: root });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(
    JSON.parse(await readFile(join(root, "dist/loom.json"), "utf8")).usage,
    "project",
  );
  await writeFile(file, `${source.trimEnd()}\nusage: both\n`);
  const invalid = await check({ projectDir: root });
  assert.ok(
    invalid.diagnostics.some(
      (item) =>
        item.code === "INVALID_DECLARATION" && item.path?.[0] === "usage",
    ),
  );
});

test("Agent entry adapters are checked against the public input without invoking them", async (t) => {
  const root = await fixture(t);
  const entry = join(root, "src/main.ts");
  await writeFile(
    entry,
    `import { agent } from "@intloom/loom-sdk";
    export default agent({ instructions: "Plan a visit.", inputTrans: (input: { city: string }) => input.city });`,
  );
  const invalid = await check({ projectDir: root });
  assert.equal(invalid.ok, false);
  assert.ok(
    invalid.diagnostics.some(
      (item) => item.code.startsWith("TS") && item.path?.[0] === "entry",
    ),
  );

  await writeFile(
    entry,
    `import { agent, type LoomInput } from "@intloom/loom-sdk";
    export default agent({ instructions: "Plan a visit.", inputTrans(_input: LoomInput) { throw new Error("must not invoke"); } });`,
  );
  const built = await build({ projectDir: root });
  assert.equal(built.ok, true, JSON.stringify(built));
  if (built.ok) assert.equal(built.manifest.entry.kind, "agent");
});

test("Compiler emits tool parameters for every Agent Step and supplies an empty object schema", async (t) => {
  const root = await fixture(t, "workflow");
  const script = join(root, "src/report.ts");
  const source = `
    import { agent, workflow, loomInputSchema, type LoomInput } from "@intloom/loom-sdk";
    const worker = agent({ instructions: "Work.", tools: [
      { name: "ready", description: "Check readiness.", fn() { throw new Error("must not invoke"); } },
      { name: "explain", description: "Read a prompt.", inputSchema: loomInputSchema, fn(input: LoomInput) { return input.prompt; } },
    ] });
    export default workflow<LoomInput>()
      .step("first", { exec: worker, input: { transform: () => "First" } })
      .step("second", { exec: worker, input: { transform: () => "Second" } }).build();
  `;
  await writeFile(script, source);
  const built = await build({ projectDir: root });
  assert.equal(built.ok, true, JSON.stringify(built));
  if (!built.ok) return;
  const steps = built.manifest.tools?.steps;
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
      .replace("workflow, loomInputSchema", "workflow, absolutePathSchema")
      .replace(
        "inputSchema: loomInputSchema, fn(input: LoomInput) { return input.prompt; }",
        "inputSchema: absolutePathSchema, fn(input: string) { return input; }",
      ),
  );
  const invalid = await check({ projectDir: root });
  assert.equal(invalid.ok, false);
  assert.ok(
    invalid.diagnostics.some(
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
  assert.equal((await check({ projectDir: root })).ok, true);
  await writeFile(
    agentFile,
    'import { agent } from "@intloom/loom-sdk"; export default agent({ instructions: "" });',
  );
  const invalid = await check({ projectDir: root });
  assert.equal(invalid.ok, false);
  assert.ok(
    invalid.diagnostics.some((item) => item.code === "INVALID_DEFINITION"),
  );
  await writeFile(
    agentFile,
    'throw new Error("top-level failure"); export default { fn: () => {} };',
  );
  const load = await check({ projectDir: root });
  assert.equal(load.ok, false);
  assert.ok(
    load.diagnostics.some(
      (item) =>
        item.code === "DEFINITION_LOAD" &&
        item.message.includes("top-level failure"),
    ),
  );
});

test("Agent and Workflow fixtures build executable definitions and complete Skill trees", async (t) => {
  for (const name of ["agent", "workflow"] as const) {
    const root = await fixture(t, name);
    const result = await build({ projectDir: root });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.ok(
      result.inspection.components.some(
        (component) => component.kind === "agent",
      ),
    );
    assert.ok(
      result.inspection.components.every(
        (component) => !component.module.startsWith("/"),
      ),
    );
    if (name === "workflow") {
      assert.ok(
        result.inspection.components.some(
          (component) =>
            component.kind === "agent" && component.path.includes("polish"),
        ),
      );
    }
    assert.equal(result.manifest.entry.kind, name);
    const metadata = JSON.parse(
      await readFile(join(root, "dist/package.json"), "utf8"),
    );
    assert.equal(metadata.loom, "./loom.json");
    assert.equal(metadata.devDependencies, undefined);
    if (name === "agent") {
      assert.equal(result.manifest.skills[0]?.metadata.name, "research");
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
    (await check({ projectDir: root })).diagnostics.some(
      (item) => item.code === "MISSING_MODULE",
    ),
  );
  await writeFile(
    yamlFile,
    yaml.replace("./assets/report-template.md", "./assets/missing.md"),
  );
  assert.ok(
    (await check({ projectDir: root })).diagnostics.some(
      (item) => item.code === "MISSING_RESOURCE",
    ),
  );
  await writeFile(yamlFile, yaml);
  const skillFile = join(root, "skills/research/SKILL.md");
  const skill = await readFile(skillFile, "utf8");
  await writeFile(skillFile, skill.replace("name: research", "name: other"));
  assert.ok(
    (await check({ projectDir: root })).diagnostics.some(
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
    (await check({ projectDir: root })).diagnostics.some(
      (item) => item.code === "PLATFORM_TOOL_CONFLICT",
    ),
  );
  await writeFile(
    source,
    `import { agent } from "@intloom/loom-sdk";
    export const researcher = agent({ instructions: "Research", tools: [{ name: "summarize", description: " ", fn: () => "summary" }] });`,
  );
  assert.ok(
    (await check({ projectDir: root })).diagnostics.some(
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
    (await check({ projectDir: flow })).diagnostics.some((item) =>
      item.message.includes("later step"),
    ),
  );
});

test("the compiler rejects undeclared runtime dependencies and does not overwrite an unrelated directory", async (t) => {
  const root = await fixture(t);
  await writeFile(
    join(root, "src/main.ts"),
    'import { z } from "zod"; export default { fn: () => { z.string().parse("ok"); } };',
  );
  assert.ok(
    (await check({ projectDir: root })).diagnostics.some(
      (item) => item.code === "UNDECLARED_DEPENDENCY",
    ),
  );
  await writeFile(
    join(root, "src/main.ts"),
    "export default { fn: () => {} };",
  );
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/user.txt"), "keep");
  assert.equal((await build({ projectDir: root })).ok, false);
  assert.equal(await readFile(join(root, "dist/user.txt"), "utf8"), "keep");
  await writeFile(join(root, "dist/loom.json"), '{"schemaVersion":"0.5"}');
  const incompatible = await build({ projectDir: root });
  assert.equal(incompatible.ok, false);
  assert.match(
    incompatible.diagnostics[0]?.message ?? "",
    /Move it aside before building/,
  );
  assert.equal(await readFile(join(root, "dist/user.txt"), "utf8"), "keep");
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
  await appendFile(
    join(root, "loom.yaml"),
    "inputSchema: ./src/input.mts\nresources: [./README.md]\n",
  );
  await writeFile(join(root, "README.md"), "User introduction.");
  await writeFile(join(root, "LICENSE"), "Fixture license.");
  await writeFile(
    join(root, "src/input.mts"),
    `import { z } from "zod";
    export default z.string().refine(async () => { throw new Error("must not parse"); }).transform(Number);`,
  );
  await writeFile(
    join(root, "src/main.ts"),
    `const scope = globalThis as typeof globalThis & { fixtureInspected?: boolean };
    if (scope.fixtureInspected) throw new Error("inspection process was reused");
    scope.fixtureInspected = true;
    const metadata = (await import(new URL("../package.json", import.meta.url).href, { with: { type: "json" } })).default;
    if (metadata.exports["."].import !== "./src/main.js") throw new Error("wrong staged metadata");
    const completed = await import(new URL("../loom.json", import.meta.url).href, { with: { type: "json" } }).then(() => true, () => false);
    export default { fn: (input: number) => { throw new Error(String(input)); } };`,
  );
  const result = await build({ projectDir: root });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.manifest.inputSchema, {
    module: "./src/input.mjs",
    export: "default",
  });
  assert.deepEqual(result.manifest.resources, ["./LICENSE", "./README.md"]);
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
  const failed = await build({ projectDir: root });
  assert.equal(failed.ok, false);
  assert.ok(
    failed.diagnostics.some(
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
    "export default { fn: (input: string) => input };",
  );
  const mismatch = await check({ projectDir: root });
  assert.equal(mismatch.ok, false);
  assert.ok(
    mismatch.diagnostics.some(
      (item) => item.code.startsWith("TS") && item.path?.[0] === "entry",
    ),
  );
});

test("declared capabilities are published and unmanaged built-ins fail before module load", async (t) => {
  const root = await fixture(t);
  await appendFile(join(root, "loom.yaml"), "permissions: [storage.create]\n");
  const result = await build({ projectDir: root });
  assert.equal(result.ok, true);
  assert.deepEqual(result.manifest.permissions, [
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
    'import "node:fs"; throw new Error("must not load"); export default { fn() {} };',
  );
  const blocked = await check({ projectDir: root });
  assert.equal(blocked.ok, false);
  assert.deepEqual(
    blocked.diagnostics.map(({ code }) => code),
    ["UNMANAGED_CAPABILITY"],
  );
});
