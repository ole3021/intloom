import assert from "node:assert/strict";
import { once } from "node:events";
import {
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { applicationOperations } from "../dist/operations.js";
import { openRuntime } from "../dist/runtime.js";
import { decodeResult } from "../dist/protocol/decode.js";
import {
  npmFixture,
  npmLoom,
  projectLoom as name,
  writeProject,
  writeJson,
} from "./fixtures/npm.mjs";

test("a new Kernel can run existing project and standalone packages with no prior history or model settings", async (t) => {
  const { root, dataDir } = await npmFixture(t);
  const projectDir = join(root, "project");
  await mkdir(projectDir);
  const note = join(projectDir, "note.md");
  await writeFile(note, "original");
  const agent = {
    entryKind: "agent",
    source: `export default {kind:"agent",instructions:"Repeat"}`,
  };
  const directory = await npmLoom(join(root, "author"), {
    ...agent,
    usage: "project",
    fileOperations: [{ action: "write", path: "note.md", kind: "file" }],
  });
  const plain = await npmLoom(join(root, "other"), agent);
  let original;
  for (const fresh of [false, true]) {
    const kernel = await openRuntime(
      { dataDir },
      async ({ prompt, model }) => ({ text: prompt, facts: { model } }),
    );
    try {
      if (!fresh) {
        const ops = applicationOperations(kernel, () => {});
        await ops.call("project", { action: "init", projectDir });
        await ops.call("project", {
          action: "add",
          projectDir,
          directory,
          confirm: true,
        });
        original = await readFile(join(projectDir, "intloom.json"), "utf8");
      }
      assert.deepEqual((await kernel.listRuns()).entries, []);
      assert.deepEqual(
        (await kernel.resolveLoom({ name, projectDir })).missingPurposes,
        ["default"],
      );
      await kernel.setGlobalSettings({ default: { id: "fixture/test" } });
      for (const selection of [{ name, projectDir }, { directory: plain }]) {
        const { loom } = await kernel.resolveLoom(selection);
        const { runId } = await kernel.startRun({
          loom,
          input: { prompt: "ready" },
        });
        assert.deepEqual((await kernel.waitRun(runId)).value, {
          data: "ready",
        });
      }
      assert.equal((await kernel.listRuns({ projectDir })).entries.length, 1);
      assert.equal(
        await readFile(join(projectDir, "intloom.json"), "utf8"),
        original,
      );
      assert.equal(await readFile(note, "utf8"), "original");
    } finally {
      await kernel.stop();
    }
    if (!fresh) await rm(dataDir, { recursive: true });
  }
});

test("file sources keep the project Store across rebuilds and npm switches, with no fallback or dependency edits", async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  const projectDir = await writeProject(join(root, "project"), "*", "^1");
  const alias = join(root, "alias");
  await symlink(projectDir, alias);
  const modules = join(projectDir, "node_modules");
  const author = join(root, "my builds");
  const directory = await npmLoom(author, {
    usage: "project",
    fileOperations: [{ action: "write", kind: "file", path: "note.md" }],
  });
  await npmLoom(globalModulesDir, { usage: "project", version: "1.3.0" });
  await npmLoom(modules, { usage: "project", version: "1.4.0" });
  const packageFile = join(projectDir, "package.json");
  const lock = join(projectDir, "package-lock.json");
  const pkg = await readFile(packageFile, "utf8");
  await writeFile(lock, "untouched");
  await writeFile(join(projectDir, "note.md"), "original");
  const kernel = await open();
  const add = (fields) =>
    kernel.project({ action: "add", projectDir: alias, ...fields });
  const select = () => kernel.resolveLoom({ name, projectDir: alias });
  const count = async (expected) => {
    const { loom } = await select();
    assert.equal(loom.source, expected);
    const { runId } = await kernel.startRun({ loom, input: {} });
    return (await kernel.waitRun(runId)).value.count;
  };
  assert.equal(await count("npm-project"), 1);
  const review = await add({ directory });
  assert.equal(review.status, "confirmation-required");
  assert.deepEqual(review.existingPaths, ["note.md"]);
  assert.equal(review.config.looms[name], "*");
  const local = await add({ directory, confirm: true });
  const source = `file:../my builds/${name}`;
  assert.equal(local.config.looms[name], source);
  assert.equal(local.loom.directory, directory);
  assert.equal(local.loom.projectDir, projectDir);
  assert.equal((await add({ name })).config.looms[name], source);
  assert.equal(await count("project-file"), 2);
  await npmLoom(author, { usage: "project", version: "1.5.0" });
  assert.equal(await count("project-file"), 3);
  assert.equal((await select()).loom.version, "1.5.0");
  await npmLoom(author, { usage: "project", version: "2.0.0" });
  await assert.rejects(select(), /does not match \^1 in package.json/);
  await npmLoom(author, { usage: "standalone" });
  await assert.rejects(add({ directory }), /not a project-only Loom/);
  await npmLoom(author, { usage: "project" });
  await writeFile(join(directory, "main.js"), "corrupt");
  await assert.rejects(select(), /Could not inspect/);
  await assert.rejects(add({ name }), /artifact changed/);
  await rm(directory, { recursive: true });
  await assert.rejects(select(), /file:/);
  await assert.rejects(add({ name }), /file:/);
  assert.equal(
    (await kernel.listLooms({ projectDir }))[0].status,
    "unavailable",
  );
  assert.equal((await add({ name, range: "^1" })).config.looms[name], "^1");
  assert.equal(await count("npm-project"), 4);
  await rm(modules, { recursive: true });
  assert.equal(await count("npm-global"), 5);
  assert.equal(await readFile(packageFile, "utf8"), pkg);
  assert.equal(await readFile(lock, "utf8"), "untouched");
  assert.equal(await readFile(join(projectDir, "note.md"), "utf8"), "original");
});

test("a file reference must be relative, point to a complete build, and match its configured name", async (t) => {
  const { root, open, globalModulesDir } = await npmFixture(t);
  const projectDir = join(root, "repo");
  await npmLoom(globalModulesDir, { usage: "project" });
  await npmLoom(root, { usage: "project", name: "other" });
  const kernel = await open();
  for (const range of [
    "file:",
    "file:/absolute",
    "file://other",
    "file:C:/dir",
    "file:../foo\\bar",
  ]) {
    await writeProject(projectDir, range);
    await assert.rejects(
      kernel.resolveLoom({ projectDir, name }),
      /Invalid configuration/,
    );
  }
  await writeProject(projectDir, "file:../other");
  await assert.rejects(
    kernel.resolveLoom({ projectDir, name }),
    /does not match/,
  );
  await assert.rejects(
    kernel.project({ action: "add", projectDir, directory: root }),
    /Invalid local/,
  );
  await kernel.project({ action: "remove", projectDir, name });
  const { config } = await kernel.project({ action: "status", projectDir });
  assert.deepEqual(config.looms, {});
  assert.ok(await readFile(join(root, "other", "loom.json"), "utf8"));
});

test("initialization alone creates configuration and never searches adjacent roots or replaces existing content", async (t) => {
  const { root, open } = await npmFixture(t);
  const kernel = await open();
  const projectDir = join(root, "python");
  const nested = join(projectDir, "nested");
  const init = () => kernel.project({ action: "init", projectDir });
  await assert.rejects(init(), /Invalid workDir/);
  await mkdir(nested, { recursive: true });
  await writeFile(join(projectDir, "main.py"), "print(42)");
  await kernel.project({ action: "init", projectDir: nested });
  for (const action of ["add", "remove", "status"])
    await assert.rejects(
      kernel.project({
        action,
        projectDir,
        ...(action !== "status" && { name }),
      }),
      /intloom project init/,
    );
  await assert.rejects(
    kernel.setProjectSettings(projectDir, {}),
    /intloom project init/,
  );
  assert.deepEqual((await readdir(projectDir)).sort(), ["main.py", "nested"]);
  assert.equal((await init()).status, "created");
  const file = join(projectDir, "intloom.json");
  const config = '{"looms":{}, "schemaVersion":"0.6"}\n';
  await writeFile(file, config);
  assert.equal((await init()).status, "ready");
  assert.equal(await readFile(file, "utf8"), config);
  assert.equal(
    await readFile(join(projectDir, "main.py"), "utf8"),
    "print(42)",
  );
  await rm(join(nested, "intloom.json"));
  await assert.rejects(
    kernel.getProjectSettings(nested),
    /intloom project init/,
  );
  for (const invalid of ["{", '{"schemaVersion":"0.6","looms":{"x":""}}']) {
    await writeFile(file, invalid);
    await assert.rejects(init(), /intloom.json/);
    assert.equal(await readFile(file, "utf8"), invalid);
  }
});

test("project add reviews paths without executing a package and remembers acceptance only for this root and operation", async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  const projectDir = join(root, "repo");
  const modules = join(projectDir, "node_modules");
  const fileOperations = [
    { action: "write", kind: "file", path: "notes.md" },
    { action: "mkdir", kind: "directory", path: "archive" },
    { action: "mkdir", kind: "directory", path: "empty" },
  ];
  await npmLoom(globalModulesDir, { usage: "project", version: "1.0.0" });
  await npmLoom(modules, {
    usage: "project",
    fileOperations,
    source: `export default {kind:"code",async fn(_,ctx) {
      await ctx.fs.write({path:"notes.md",content:"replace",deliver:true});
    }}`,
  });
  const kernel = await open();
  const { call } = applicationOperations(kernel, () => {});
  const project = async (request) =>
    decodeResult("project", await call("project", { projectDir, ...request }));
  await project({ action: "init" });
  const file = join(projectDir, "notes.md");
  await mkdir(join(projectDir, "archive"));
  await writeFile(file, "original");
  const request = { action: "add", name, range: "^1.2" };
  const preview = await project(request);
  assert.equal(preview.status, "confirmation-required");
  assert.deepEqual(preview.existingPaths, ["notes.md", "archive"]);
  assert.deepEqual((await project({ action: "status" })).config.looms, {});
  assert.deepEqual(
    (await project({ ...request, confirm: true })).config.looms,
    { [name]: "^1.2" },
  );
  assert.equal((await project(request)).status, "added");
  assert.deepEqual((await kernel.listRuns()).entries, []);
  assert.deepEqual((await readdir(projectDir)).sort(), [
    "archive",
    "intloom.json",
    "node_modules",
    "notes.md",
  ]);
  const selected = await kernel.resolveLoom({ name, projectDir });
  assert.equal(selected.loom.source, "npm-project");
  assert.deepEqual(selected.fileOperations, fileOperations);
  assert.equal(selected.existingPaths, undefined);
  const { runId } = await kernel.startRun({ loom: selected.loom, input: {} });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.deepEqual(result.files, []);
  assert.equal(await readFile(file, "utf8"), "original");
  await project({ action: "remove", name });
  assert.equal(await readFile(file, "utf8"), "original");
  await writeJson(join(projectDir, "intloom.json"), {
    schemaVersion: "0.6",
    looms: { [name]: "*" },
  });
  assert.deepEqual(
    (await kernel.resolveLoom({ name, projectDir })).existingPaths,
    preview.existingPaths,
  );
  await assert.rejects(
    kernel.startRun({ loom: selected.loom, input: {} }),
    /Existing project paths/,
  );
});

test("project credentials stay inside the provider process and never override inherited global purposes", async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  const projectDir = join(root, "repo");
  await mkdir(projectDir);
  const authorizations = [];
  const server = createServer((req, res) => {
    authorizations.push(req.headers.authorization);
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        model: "review",
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: "done" },
          },
        ],
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  await npmLoom(globalModulesDir, {
    usage: "project",
    entryKind: "agent",
    source: `export default {kind:"agent",instructions:"Review."}`,
  });
  const kernel = await open();
  const { call } = applicationOperations(kernel, () => {});
  const id = { type: "openai_compatible", instance: "work" };
  const model = { ...id, model: "review" };
  const config = {
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    authMethod: "none",
    models: { review: {} },
  };
  await call("saveProvider", { ...id, create: true, config });
  await kernel.setGlobalSettings({ default: model, reasoning: model });
  const file = join(projectDir, "intloom.json");
  const providers = {
    [id.type]: {
      work: { ...config, authMethod: "api_key", apiKeyEnv: "PROJECT_TOKEN" },
    },
  };
  await writeJson(file, {
    schemaVersion: "0.6",
    looms: { [name]: "*" },
    providers,
    models: { default: model },
  });
  const load = () => kernel.resolveLoom({ name, projectDir });
  const broken = await load();
  assert.deepEqual(broken.missingPurposes, ["default"]);
  assert.match(broken.effectiveModels.default.issue, /PROJECT_TOKEN/);
  assert.deepEqual(broken.effectiveModels.reasoning, {
    model,
    source: "global",
  });
  const start = () =>
    kernel.startRun({ loom: broken.loom, input: { prompt: "review" } });
  await assert.rejects(start(), /PROJECT_TOKEN/);
  assert.deepEqual(authorizations, []);
  const key = "fixture-only-value";
  const env = join(projectDir, ".env");
  await writeFile(env, `PROJECT_TOKEN="${key}"\n`);
  await kernel.setModel({ scope: "project", projectDir }, "default", model);
  const preview = await load();
  assert.deepEqual(preview.missingPurposes, []);
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(authorizations, [`Bearer ${key}`]);
  const status = await call("project", { action: "status", projectDir });
  assert.deepEqual(status.config.providers, providers);
  for (const value of [
    preview,
    status,
    result,
    await kernel.getRun(runId),
    await kernel.listHistory(runId),
    await readFile(file, "utf8"),
  ])
    assert.equal(JSON.stringify(value).includes(key), false);
  await rm(env);
  await assert.rejects(start(), /PROJECT_TOKEN/);
  await kernel.setModel({ scope: "project", projectDir }, "default", null);
  assert.equal((await load()).effectiveModels.default.source, "global");
  await kernel.waitRun((await start()).runId);
  assert.deepEqual(authorizations, [`Bearer ${key}`, undefined]);
});
