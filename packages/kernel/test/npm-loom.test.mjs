import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { startServer } from "../dist/diagnostics.js";
import {
  npmFixture,
  npmLoom,
  projectLoom,
  writeJson,
  writeProject,
} from "./fixtures/npm.mjs";

test("global discovery exposes both uses without importing package code", async (t) => {
  const { root, dataDir, globalModulesDir, open } = await npmFixture(t);
  const global = await npmLoom(globalModulesDir, { usage: "project" });
  const ordinary = await npmLoom(join(root, "builds"), {
    name: "ordinary-loom",
    description: {
      definition: { input: { kind: "default" }, requiredModels: [] },
    },
    source:
      'throw new Error("imported only on selection"); export default { kind: "code", fn() {} };',
  });
  await symlink(ordinary, join(globalModulesDir, "ordinary-loom"));
  await mkdir(join(globalModulesDir, "not-a-loom"));
  await writeJson(join(globalModulesDir, "not-a-loom/package.json"), {
    name: "not-a-loom",
  });
  const kernel = await open();
  assert.deepEqual(
    (await kernel.listLooms()).map(({ status, packageName, usage }) => ({
      status,
      packageName,
      usage,
    })),
    [
      { status: "available", packageName: projectLoom, usage: "project" },
      {
        status: "available",
        packageName: "ordinary-loom",
        usage: "standalone",
      },
    ],
  );
  await assert.rejects(
    kernel.loadLoom({ name: projectLoom }),
    /requires a Loom project/,
  );
  await assert.rejects(
    kernel.loadLoom({ name: "not-installed" }),
    /No usable global installation of not-installed/,
  );
  await assert.rejects(kernel.loadLoom({ name: "../tool" }), {
    type: "validation",
  });
  assert.equal(
    (await kernel.loadLoom({ name: "ordinary-loom" })).entryKind,
    "code",
  );
  await assert.rejects(
    kernel.loadLoom({ directory: global }),
    /requires a project selection/,
  );
  await assert.rejects(
    kernel.startRun({
      loom: {
        name: projectLoom,
        version: "1.2.3",
        schemaVersion: "0.6",
        source: "local-build",
        directory: global,
      },
      input: {},
    }),
    /selected Loom has changed/,
  );
  assert.deepEqual((await kernel.listRuns()).entries, []);
  assert.deepEqual((await kernel.listExes()).entries, []);
  await assert.rejects(
    startServer({ dataDir, globalModulesDir: join(root, "absent") }),
    /discover npm global Looms/,
  );
});

test("targeted reload updates one package; global refresh discovers the rest without running their entry", async (t) => {
  const { globalModulesDir, open } = await npmFixture(t);
  const name = "first-loom";
  await npmLoom(globalModulesDir, { name, schema: "{first:z.string()}" });
  const server = await open();
  const original = await server.loadLoom({ name });
  assert.ok(original.input.schema.properties.first);
  await npmLoom(globalModulesDir, {
    name,
    schema: "{second:z.number()}",
    version: "2.0.0",
  });
  await npmLoom(globalModulesDir, {
    name: "second-loom",
    description: {
      definition: { input: { kind: "default" }, requiredModels: [] },
    },
    source: `throw Error("enumeration imported code");`,
  });
  const refreshed = await server.loadLoom({ name });
  assert.ok(refreshed.input.schema.properties.second);
  assert.deepEqual(
    (await server.listLooms()).map(({ packageName, version }) => [
      packageName,
      version,
    ]),
    [[name, "2.0.0"]],
  );
  assert.deepEqual(
    (await server.refreshLooms()).map((entry) => entry.packageName),
    [name, "second-loom"],
  );
  assert.deepEqual((await server.listRuns()).entries, []);
  assert.deepEqual((await server.listExes()).entries, []);
});

test("the actual npm source owns the input preview and binding; the project owns the Store", {
  timeout: 20_000,
}, async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  const global = await npmLoom(globalModulesDir, {
    usage: "project",
    schema: "{ globalText: z.string() }",
  });
  const project = await writeProject(join(root, "first"), "^1.2.0", "^1.2.0");
  const other = await writeProject(join(root, "second"), "1.2.3");
  const local = await npmLoom(join(project, "node_modules"), {
    usage: "project",
    version: "1.3.0",
    schema: "{ localCount: z.number() }",
    requireWorkDir: true,
  });
  const kernel = await open();
  const select = (projectDir = project) =>
    kernel.loadLoom({ name: projectLoom, projectDir });
  const first = await select();
  assert.equal(first.input.schema.properties.localCount.type, "number");
  assert.equal(first.loom.source, "npm-project");
  assert.equal(first.loom.directory, local);
  assert.equal(first.loom.version, "1.3.0");
  assert.equal(
    (await kernel.listLooms({ projectDir: project }))[0].source,
    "npm-project",
  );
  await assert.rejects(
    kernel.startRun({
      loom: first.loom,
      input: { localCount: 2 },
      workDir: other,
    }),
    /uses its project root/,
  );

  async function run(loaded, input, workDir, count) {
    const { runId } = await kernel.startRun({ loom: loaded.loom, input });
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    assert.deepEqual(result.value, {
      input,
      workDir,
      count,
      version: loaded.loom.version,
    });
    const record = await kernel.getRun(runId);
    assert.deepEqual(record.loom, loaded.loom);
    assert.equal(record.workDir, workDir);
    const [execution] = (await kernel.listExes({ runId })).entries;
    assert.deepEqual(execution.package, {
      name: projectLoom,
      version: loaded.loom.version,
    });
  }
  await run(first, { localCount: 2 }, project, 1);
  await run(first, { localCount: 3 }, project, 2);
  await npmLoom(join(project, "node_modules"), {
    usage: "project",
    version: "1.4.0",
    schema: "{ localLabel: z.string() }",
  });
  await assert.rejects(
    kernel.startRun({ loom: first.loom, input: { localCount: 2 } }),
    /selected Loom has changed/,
  );
  const upgraded = await select();
  assert.equal(upgraded.input.schema.properties.localLabel.type, "string");
  await run(upgraded, { localLabel: "installed upgrade" }, project, 3);
  await rm(local, { recursive: true });
  await assert.rejects(
    kernel.startRun({
      loom: upgraded.loom,
      input: { localLabel: "old source" },
    }),
    /selected Loom has changed/,
  );

  const fallback = await select();
  assert.equal(fallback.loom.source, "npm-global");
  assert.equal(fallback.loom.directory, global);
  assert.equal(fallback.loom.projectDir, project);
  assert.equal(fallback.input.schema.properties.globalText.type, "string");
  await run(fallback, { globalText: "first" }, project, 4);
  await run(await select(other), { globalText: "other" }, other, 1);
  await run(fallback, { globalText: "first again" }, project, 5);
});

test("only absent project packages can fall back and both version requirements apply", async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  const projectDir = await writeProject(
    join(root, "project"),
    "1.2.3",
    "^1.2.0",
  );
  const modules = join(projectDir, "node_modules");
  const local = await npmLoom(modules, { version: "1.3.0", usage: "project" });
  await npmLoom(globalModulesDir, { usage: "project" });
  const kernel = await open();
  const select = () => kernel.loadLoom({ name: projectLoom, projectDir });
  await assert.rejects(select(), /1.3.0 does not match 1.2.3 in intloom.json/);
  const [unavailable] = await kernel.listLooms({ projectDir });
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.error.details.version, "1.3.0");
  await writeFile(join(local, "loom.json"), "not JSON");
  await assert.rejects(select(), /Could not load npm Loom/);
  await rm(local, { recursive: true });
  await symlink(join(projectDir, "missing-link-target"), local);
  await assert.rejects(select(), /Broken project installation/);
  await rm(local);
  await mkdir(local);
  await assert.rejects(select(), /Could not load npm Loom/);
  await rm(local, { recursive: true });
  await writeProject(projectDir, "1.2.3", "^2");
  await assert.rejects(select(), /1.2.3 does not match \^2 in package.json/);
  await writeProject(projectDir, "1.2.3", "file:../project-tool");
  await assert.rejects(select(), /requires its declared project installation/);
  await writeJson(join(projectDir, "package.json"), {
    devDependencies: { [projectLoom]: "1.2.3" },
  });
  await assert.rejects(select(), /Unsupported local dependency declaration/);
  await writeProject(projectDir, "*", "*");
  await npmLoom(modules, { version: "1.2.3" });
  await assert.rejects(select(), /is not a project Loom/);
  await rm(local, { recursive: true });
  await npmLoom(globalModulesDir, { usage: "project", version: "2.0.0-rc.1" });
  await assert.rejects(
    select(),
    /2.0.0-rc.1 does not match \* in intloom.json/,
  );
  await writeProject(projectDir, "2.0.0-rc.1", "2.0.0-rc.1");
  assert.equal((await select()).loom.version, "2.0.0-rc.1");
});

test("project identity stays at the selected root, even for an installed hoisted link", {
  timeout: 20_000,
}, async (t) => {
  const { root, dataDir, globalModulesDir, open } = await npmFixture(t);
  const workspace = join(root, "workspace");
  const projectDir = await writeProject(
    join(workspace, "project"),
    "1.2.3",
    "1.2.3",
  );
  const realBuild = await npmLoom(join(root, "workspace-builds"), {
    usage: "project",
  });
  const visible = join(workspace, "node_modules", projectLoom);
  await mkdir(dirname(visible), { recursive: true });
  await symlink(realBuild, visible);
  await npmLoom(globalModulesDir);
  const kernel = await open();
  const alias = join(root, "selected-project");
  await symlink(projectDir, alias);
  const { loom } = await kernel.loadLoom({
    name: projectLoom,
    projectDir: alias,
  });
  assert.equal(loom.source, "npm-project");
  assert.equal(loom.projectDir, projectDir);
  assert.equal(loom.directory, realBuild);
  const ordinary = await kernel.loadLoom({ name: projectLoom });
  const { runId } = await kernel.startRun({
    loom: ordinary.loom,
    input: {},
    workDir: alias,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const run = await kernel.getRun(runId);
  assert.equal(run.loom.source, "npm-global");
  assert.equal(run.loom.projectDir, undefined);
  assert.equal(run.workDir, projectDir);

  const nested = join(projectDir, "nested");
  await mkdir(nested);
  await assert.rejects(
    kernel.listLooms({ projectDir: nested }),
    /intloom.json/,
  );
  await assert.rejects(
    kernel.listLooms({ projectDir: dataDir }),
    /Invalid Loom project directory/,
  );
  await writeJson(join(projectDir, "intloom.json"), {
    schemaVersion: "0.6",
    looms: {},
  });
  assert.deepEqual(await kernel.listLooms({ projectDir }), []);
  await assert.rejects(
    kernel.loadLoom({ name: projectLoom, projectDir }),
    /not enabled/,
  );
  for (const invalid of [
    { dependencies: { [projectLoom]: "*" } },
    { looms: { [projectLoom]: { version: "1.2.3" } } },
    { looms: { [projectLoom]: "latest" } },
    { looms: {}, permissions: {} },
  ]) {
    await writeJson(join(projectDir, "intloom.json"), {
      schemaVersion: "0.6",
      ...invalid,
    });
    await assert.rejects(kernel.listLooms({ projectDir }), /intloom.json/);
  }
});

test("project Runs use their project root for files and commands without authorization questions", {
  timeout: 20_000,
}, async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  const projectDir = await writeProject(join(root, "project"));
  const config = join(projectDir, "intloom.json");
  const alternate = join(projectDir, "project-config.json");
  await rename(config, alternate);
  await symlink(alternate, config);
  const outside = join(root, "outside.txt");
  const input = join(root, "input.txt");
  await writeFile(outside, "outside");
  await writeFile(input, "explicit input");
  await writeFile(join(projectDir, "existing.md"), "before");
  await symlink(outside, join(projectDir, "outside-link"));
  await npmLoom(globalModulesDir, {
    usage: "project",
    permissions: ["input.read", "storage.create"],
    source: `export default { kind: "code", async fn(input, ctx) {
      const old = await ctx.fs.read({ path: "existing.md" });
      await ctx.fs.mkdir({ path: "results" });
      await ctx.fs.write({ path: "results/new.md", content: old });
      await ctx.fs.write({ path: "existing.md", content: "after", overwrite: true });
      const saved = await ctx.storage.save({ filename: "result.md", content: old });
      const exists = await ctx.storage.save({ filename: "existing.md", content: "overwrite" });
      const supplied = await ctx.fs.read({ path: input.files[0] });
       if (await ctx.fs.read({path:"outside-link"}) !== "outside") throw new Error("wrong target");
       await ctx.process.run({ command:process.execPath, args:["-e",""], cwd:ctx.workDir });
      await ctx.fs.write({ path: "remove-me.md", content: "temporary project content" });
      await ctx.fs.remove({ path: "remove-me.md" });
      return { saved, exists, supplied };
    } };`,
  });
  const kernel = await open();
  const { loom } = await kernel.loadLoom({ name: projectLoom, projectDir });
  const { runId } = await kernel.startRun({ loom, input: { files: [input] } });
  assert.deepEqual((await kernel.getRun(runId)).questions, []);
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, {
    saved: "saved",
    exists: "exists",
    supplied: "explicit input",
  });
  assert.deepEqual((await kernel.getRun(runId)).questions, []);
  assert.equal(
    await readFile(join(projectDir, "existing.md"), "utf8"),
    "after",
  );
  assert.equal(
    await readFile(join(projectDir, "results/new.md"), "utf8"),
    "before",
  );
  assert.equal(await readFile(join(projectDir, "result.md"), "utf8"), "before");
  assert.ok((await stat(config)).isFile());
  await assert.rejects(stat(join(projectDir, "remove-me.md")), {
    code: "ENOENT",
  });
  assert.deepEqual(JSON.parse(await readFile(config, "utf8")).looms, {
    [projectLoom]: "*",
  });
});
