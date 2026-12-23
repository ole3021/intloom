import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { artifactIdentity } from "@intloom/loom-sdk/framework";
import { build, check } from "../src/index.ts";
import { enableNodeTypes, fixture } from "./fixtures/source.ts";

async function compiled(root: string) {
  const result = await build(root);
  assert.equal(result.built, true, JSON.stringify(result));
  assert.ok("entries" in result.manifest);
  return result.manifest;
}

test("file operations include stable paths and directory prefixes without guessing user inputs", async (t) => {
  const root = await fixture(t);
  await enableNodeTypes(root);
  await writeFile(
    join(root, "src/main.ts"),
    `
    import { code } from "@intloom/loom-sdk";
    import { join } from "node:path";
    const dest = "unused.md";
    export default code({ async fn(input, ctx) {
      const folder = "wiki";
      const path = join(folder, "log.md");
      await ctx.fs.write({path, content: "started", deliver: true});
      await ctx.fs.write({path: "./wiki/log.md", content: "done", overwrite: true});
      await ctx.fs.mkdir({path: "inbox"});
      await ctx.fs.write({path: \`\${folder}/pages/\${input.prompt}.md\`, content:""});
      await ctx.fs.remove({path:"wiki/old"});
      await ctx.fs.write({path: input.prompt ?? "", content: ""});
      const write = (dest: string) => ctx.fs.write({path: dest, content: ""});
      await write(input.prompt ?? "");
      await ctx.fs.write({path:"../outside",content:""});
      await ctx.fs.read({path:"source"});
    }});
  `,
  );
  const manifest = await compiled(root);
  assert.deepEqual(manifest.fileOperations, [
    { action: "mkdir", path: "inbox", kind: "directory" },
    { action: "write", path: "wiki/log.md", kind: "file" },
    { action: "remove", path: "wiki/old", kind: "path" },
    { action: "write", path: "wiki/pages", kind: "directory" },
  ]);
  assert.notEqual(
    artifactIdentity(manifest),
    artifactIdentity({ ...manifest, fileOperations: [] }),
  );
});

test("build identity includes compiled declarations, resources and normalized metadata across different project directories", async (t) => {
  const a = await fixture(t, "agent");
  const b = await fixture(t, "agent");
  const initial = await compiled(a);
  const { artifact } = initial;
  assert.equal(artifact.formatVersion, 5);
  assert.equal(
    artifact.buildId,
    createHash("sha256").update(artifactIdentity(initial)).digest("hex"),
  );
  assert.deepEqual(artifact, (await compiled(b)).artifact);
  assert.ok(initial.entries.main);
  const { definition } = initial.entries.main;
  assert.deepEqual(definition.requiredPurposes, ["default"]);
  assert.deepEqual(definition.entryAgent, { modelPurpose: "default" });
  assert.equal(definition.input.kind, "default");
  assert.equal(definition.input.schema?.type, "object");
  const directory = join(a, "dist");
  const [packed] = JSON.parse(
    execFileSync(
      "npm",
      [
        "pack",
        "--ignore-scripts",
        "--offline",
        "--json",
        "--pack-destination",
        a,
      ],
      { cwd: directory, encoding: "utf8" },
    ),
  );
  const paths = artifact.files.map(({ path }) => path);
  assert.deepEqual(
    [...paths, "loom.json"].sort(),
    packed.files.map((file: { path: string }) => file.path).sort(),
  );
  assert.ok(paths.includes("skills/research/references/evidence.md"));
  assert.ok(paths.includes("src/assistant.d.ts"));
  assert.ok(paths.includes("src/assistant.js.map"));
  for (const { path, sha256 } of artifact.files)
    assert.equal(
      createHash("sha256")
        .update(await readFile(join(directory, path)))
        .digest("hex"),
      sha256,
      path,
    );
  await appendFile(join(a, "assets/report-template.md"), "More evidence.");
  const updated = (await compiled(a)).artifact;
  assert.notEqual(updated.buildId, artifact.buildId);
  await appendFile(join(a, "loom.yaml"), "requireWorkDir: true\n");
  const metadata = (await compiled(a)).artifact;
  assert.deepEqual(metadata.files, updated.files);
  assert.notEqual(metadata.buildId, updated.buildId);
  await appendFile(join(a, "src/assistant.ts"), "\nexport const version = 2;");
  assert.notEqual((await compiled(a)).artifact.buildId, metadata.buildId);
});

test("check and build reject nested archive exclusions and empty directories before publishing", async (t) => {
  const root = await fixture(t);
  await appendFile(
    join(root, "loom.yaml"),
    "resources: [./templates, ./package-lock.json]\n",
  );
  await mkdir(join(root, "templates/empty"), { recursive: true });
  await writeFile(join(root, "templates/header.txt"), "Required header");
  await writeFile(join(root, "templates/footer.txt"), "Footer");
  for (const name of [".npmignore", ".gitignore", "header.ORIG"])
    await writeFile(join(root, "templates", name), "header.txt\n");
  await writeFile(join(root, "package-lock.json"), "{}");
  for (const prepare of [check, build]) {
    const result = await prepare(root);
    assert.ok("issues" in result, JSON.stringify(result));
    assert.deepEqual(
      result.issues
        .filter((item) => item.code === "INVALID_RESOURCE")
        .map((item) => item.file)
        .sort(),
      [
        "package-lock.json",
        "templates/.gitignore",
        "templates/.npmignore",
        "templates/empty",
        "templates/header.ORIG",
      ],
    );
  }
});

test("second load detects changing model purpose before output replacement", async (t) => {
  const root = await fixture(t);
  const initial = await compiled(root);
  await writeFile(
    join(root, "src/main.ts"),
    `
    import {agent} from "@intloom/loom-sdk";
    const completed = await import(new URL("../loom.json", import.meta.url).href, { with: { type: "json" } }).then(() => true, () => false);
    export default agent({ instructions: "Work",modelPurpose:completed?"reasoning":"coding" });
  `,
  );
  const result = await build(root);
  assert.equal(result.built, false, JSON.stringify(result));
  assert.equal(result.issues[0].code, "UNSTABLE_DEFINITION");
  assert.match(result.issues[0].message, /model purpose/);
  assert.deepEqual(
    JSON.parse(await readFile(join(root, "dist/loom.json"), "utf8")),
    initial,
  );
});

test("a Workflow retains each use of an Agent and detects changing effort even when purposes are stable", async (t) => {
  const root = await fixture(t, "workflow");
  const file = join(root, "src/report.ts");
  const source = `
    import { agent, workflow } from "@intloom/loom-sdk";
    import { z } from "@intloom/loom-sdk/zod";
    const reviewer = agent({ instructions:"Compare",modelPurpose:"reasoning",modelOptions:{reasoningEffort:"medium"} });
    export default workflow({inputSchema:z.string(),outputSchema:z.string()})
      .step("review", reviewer,{input:{transform:()=>"Review"}})
      .step("recheck", reviewer,{input:{transform:()=>"Recheck"},modelOptions:{reasoningEffort:"high"}})
      .build();
  `;
  await writeFile(file, source);
  const initial = await compiled(root);
  assert.ok(initial.entries.main);
  const { steps, requiredPurposes } = initial.entries.main.definition;
  assert.deepEqual(requiredPurposes, ["reasoning"]);
  assert.deepEqual(
    steps?.map((step) => step.kind === "agent" && step.agent),
    [
      {
        modelPurpose: "reasoning",
        suggestion: { source: "agent", value: "medium" },
      },
      {
        modelPurpose: "reasoning",
        suggestion: { source: "step", value: "high" },
      },
    ],
  );
  await writeFile(
    file,
    source.replace(
      '"high"',
      `
    await import(new URL("../loom.json", import.meta.url).href, {with:{type:"json"}}).then(()=>"low" as const,()=>"high" as const)
  `,
    ),
  );
  const result = await check(root);
  assert.equal(result.passed, false, JSON.stringify(result));
  assert.equal(result.issues[0].code, "UNSTABLE_DEFINITION");
  assert.match(
    result.issues[0].message,
    /reasoning suggestion for Step 'recheck'/,
  );
});
