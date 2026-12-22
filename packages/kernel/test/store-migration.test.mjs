import assert from "node:assert/strict";
import {
  chmod,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { applicationOperations } from "../dist/operations.js";
import { decodeResult } from "../dist/protocol/decode.js";
import { loomDataKey, loomDirectory } from "../dist/paths.js";
import {
  npmFixture,
  npmLoom,
  writeJson,
  writeProject,
  projectLoom,
} from "./fixtures/npm.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { interaction } from "./fixtures/runtime.mjs";
import { seal } from "./fixtures/seal.mjs";

const name = "@fixture/inventory";
const source = `export default {kind:"code",async fn(input,context){
  await context.storage.set("private",context.loom.version);
  if(input.prompt==="seed") await context.storage.set("legacy",{price:12},{scope:"loom"});
  return (await context.storage.list({scope:"loom"})).entries;
}}`;
const first = `async up(store) {
  if(process.env.PRIVATE_TEST_ENV || store.close || store.fs || await store.get("private")) throw Error("wrong scope");
  const record=await store.get("legacy");
  if(!record) throw Error("repeated migration");
  await store.set("price", record.price);
  await store.delete("legacy");
},async validate(read){
  return !read.set && !read.delete && await read.get("price")===12 && (await read.list()).entries.length===1;
}`;
const second = `async up(store) {
  await store.set("price", (await store.get("price"))*100);
},async validate(read){return await read.get("price")===1200}`;

async function packageWithMigrations(root, version, nodes, options = {}) {
  const directory = await npmLoom(root, { name, version, source, ...options });
  const file = join(directory, "loom.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  manifest.loomProtocol = "0.8";
  manifest.migrations = {};
  for (const [key, body] of Object.entries(nodes)) {
    const module = `./v${key}.js`;
    manifest.migrations[key] = { module, export: "default" };
    await writeFile(
      join(directory, module),
      `export default {kind:"migration",${body}}`,
    );
  }
  await writeJson(file, manifest);
  await seal(directory);
  return directory;
}

function client(kernel) {
  const { call } = applicationOperations(kernel, () => {});
  return async (operation, input) =>
    decodeResult(operation, await call(operation, input), input);
}
async function execute(kernel, loom, prompt = "read") {
  const { runId } = await kernel.startRun({ loom, input: { prompt } });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  return { runId, result };
}
const reason = (expected) => (error) => error.details?.reason === expected;

test("imports preserve Store and settings identity, default changes activate a checked copy, and earlier versions cannot write to migrated data", async (t) => {
  const { root, dataDir, globalModulesDir, open } = await npmFixture(t);
  const original = await npmLoom(globalModulesDir, {
    name,
    version: "1.0.0",
    source,
  });
  const server = await open();
  const call = client(server);
  const global = await call("resolveLoom", { name });
  const { runId, result } = await execute(server, global.loom, "seed");
  await server.setLoomSettings(global.loom, { workDir: root });
  const imported = await call("installLoom", { name, fromGlobal: true });
  const { loom: old } = await call("acquireLoom", { name });
  assert.equal(old.source, "managed");
  assert.equal(imported.default, true);
  assert.equal(loomDataKey(old), loomDataKey(global.loom));
  assert.deepEqual((await execute(server, old)).result.value, result.value);
  assert.deepEqual(await server.getLoomSettings(old), { workDir: root });
  assert.equal((await call("listLooms", {})).length, 1);
  const shared = loomDirectory(dataDir, loomDataKey(old));
  const bytes = await readFile(join(shared, "store.sqlite"));
  const runBytes = await readFile(join(shared, "storage", `${runId}.sqlite`));
  const failed = "2.0.0";
  await packageWithMigrations(globalModulesDir, failed, {
    "2.0.0":
      'async up(store){await store.delete("legacy")},validate(){return false}',
  });
  const pending = await call("installLoom", { name, fromGlobal: true });
  assert.equal(pending.default, false);
  assert.equal(pending.store.status, "migration-required");
  const selection = await call("acquireLoom", { name, version: failed });
  await assert.rejects(
    call("startRun", { loom: selection.loom, input: {} }),
    reason("migration-required"),
  );
  await assert.rejects(
    call("useLoom", { name, version: failed }),
    reason("migration-failed"),
  );
  assert.deepEqual((await call("resolveLoom", { name })).loom, old);
  assert.deepEqual((await execute(server, old)).result.value, result.value);
  assert.deepEqual(
    (await readdir(shared)).filter((p) => p.endsWith(".sqlite")),
    ["store.sqlite"],
  );
  const version = "2.10.0";
  const nodes = { "2.10.0": second, "2.2.0": first };
  await packageWithMigrations(globalModulesDir, version, nodes);
  await call("installLoom", { name, fromGlobal: true });
  assert.equal((await call("resolveLoom", { name })).loom.version, old.version);
  const active = await call("useLoom", { name, version });
  assert.deepEqual(active.store.applied, ["2.2.0", "2.10.0"]);
  const newer = await call("resolveLoom", { name });
  assert.equal(newer.loom.version, version);
  assert.equal(newer.workDir.path, root);
  assert.deepEqual((await execute(server, newer.loom)).result.value, [
    { key: "price", value: 1200 },
  ]);
  assert.deepEqual((await server.getRunResult(runId)).result, result);
  await assertHistoryRebuild(server, runId);
  assert.deepEqual(
    await readFile(join(shared, "storage", `${runId}.sqlite`)),
    runBytes,
  );
  assert.deepEqual(await readFile(join(shared, "store.sqlite")), bytes);
  assert.equal((await call("useLoom", { name, version })).default, true);
  await assert.rejects(
    call("useLoom", { name, version: old.version }),
    reason("incompatible"),
  );
  const exact = await call("acquireLoom", { name, version: old.version });
  assert.equal(exact.store.status, "incompatible");
  assert.equal((await call("resolveLoom", { name })).loom.version, version);
  await assert.rejects(
    call("startRun", { loom: old, input: {} }),
    reason("incompatible"),
  );
  await assert.rejects(
    call("removeLoom", { name, version }),
    /different default/,
  );
  await rm(original, { recursive: true });
  await server.stop();
  const prefix = join(root, "new-prefix");
  await mkdir(prefix);
  const restarted = await open({ globalModulesDir: prefix });
  const again = client(restarted);
  assert.deepEqual((await again("resolveLoom", { name })).loom, newer.loom);
  assert.deepEqual((await execute(restarted, newer.loom)).result.value, [
    { key: "price", value: 1200 },
  ]);
  assert.deepEqual(
    (await again("listInstallations", { name })).map((v) => [
      v.version,
      v.default,
    ]),
    [
      [version, true],
      [failed, false],
      ["1.0.0", false],
    ],
  );
  await again("removeLoom", { name, version: old.version });
  await assert.rejects(
    restarted.startRun({ loom: old, input: {} }),
    /No managed installation/,
  );
  assert.deepEqual((await restarted.getRunResult(runId)).result, result);
});

test("an open, paused or resumable Workflow blocks migration until cancellation or an explicit, recorded decision", async (t) => {
  const { globalModulesDir, open } = await npmFixture(t);
  await npmLoom(globalModulesDir, {
    name,
    version: "1.0.0",
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:z.strictObject({prompt:z.string().optional()}),outputSchema:z.string(),steps:[{
    name:"review",component:{kind:"code",async fn(input,ctx){
      await ctx.storage.set("legacy",{price:12},{scope:"loom"});
      if(input.prompt==="fail") throw Error("failed");
      await ctx.user.ask({mode:"confirm",question:"Ready?"});
      return "ok";
    }}
  }]}`,
  });
  const server = await open();
  const call = client(server);
  const { loom } = await call("acquireLoom", { name });
  const { runId } = await server.startRun({ loom, input: { prompt: "fail" } });
  const failure = await server.waitRun(runId);
  assert.equal(failure.execution.status, "failed");
  const waiting = await server.startRun({ loom, input: { prompt: "wait" } });
  await interaction(server, waiting.runId);
  const version = "2.2.0";
  await packageWithMigrations(globalModulesDir, version, { [version]: first });
  await call("installLoom", { name, fromGlobal: true });
  for (const paused of [false, true]) {
    if (paused) await call("pause", { runId: waiting.runId });
    await assert.rejects(call("useLoom", { name, version }), (e) => {
      assert.equal(e.details.reason, "migration-blocked");
      assert.deepEqual(e.details.open, [waiting.runId]);
      assert.deepEqual(e.details.resumable, [runId]);
      return true;
    });
  }
  await assert.rejects(
    call("abandonResume", { runId: waiting.runId, confirmed: true }),
    /Only a failed Workflow/,
  );
  await call("cancel", { runId: waiting.runId });
  assert.equal(
    (await server.waitRun(waiting.runId)).execution.status,
    "cancelled",
  );
  await assert.rejects(call("abandonResume", { runId }));
  await assert.rejects(
    call("useLoom", { name, version }),
    reason("migration-blocked"),
  );
  const state = await server.getRunState(runId);
  await call("abandonResume", { runId, confirmed: true });
  await call("abandonResume", { runId, confirmed: true });
  const after = await call("state", { runId });
  assert.ok(after.snapshot.state.resumeAbandonedAt);
  assert.equal(after.snapshot.state.elapsedMs, state.state.elapsedMs);
  assert.equal(after.snapshot.revision, state.revision + 1);
  assert.equal(
    (await call("history", { runId })).entries.at(-1).type,
    "resume-abandoned",
  );
  await assertHistoryRebuild(server, runId);
  await call("useLoom", { name, version });
  for (const op of ["previewResume", "resume"])
    await assert.rejects(call(op, { runId }), /no failed Workflow Step/);
  assert.deepEqual((await server.getRunResult(runId)).result, failure);
});

test("a fresh project starts at the current Store baseline without running historical migration code", async (t) => {
  const { root, globalModulesDir, open } = await npmFixture(t);
  await packageWithMigrations(
    globalModulesDir,
    "2.0.0",
    { "2.0.0": first },
    { usage: "project", name: projectLoom },
  );
  const server = await open();
  const call = client(server);
  for (const dir of ["original", "clone"]) {
    const projectDir = await writeProject(join(root, dir));
    const selection = { name: projectLoom, projectDir };
    if (dir === "original")
      await call("project", { action: "add", ...selection });
    const { loom, store } = await call("resolveLoom", selection);
    assert.equal(store.status, "ready");
    assert.deepEqual(store.applied, dir === "original" ? ["2.0.0"] : []);
    assert.deepEqual((await execute(server, loom)).result.value, []);
    assert.deepEqual((await call("resolveLoom", selection)).store.applied, [
      "2.0.0",
    ]);
  }
});

test("project and local builds must explicitly migrate their own scope, and failed activation keeps the original", async (t) => {
  const { root, dataDir, open } = await npmFixture(t);
  const server = await open();
  const call = client(server);
  const project = await writeProject(join(root, "project"), "*", "*");
  for (const useProject of [false, true]) {
    const modules = useProject
      ? join(project, "node_modules")
      : join(root, "local");
    const options = useProject
      ? { usage: "project", name: projectLoom }
      : { name };
    const directory = await npmLoom(modules, {
      ...options,
      version: "1.0.0",
      source,
    });
    const target = useProject
      ? { name: projectLoom, projectDir: project }
      : { directory };
    const old = await call("resolveLoom", target);
    await execute(server, old.loom, "seed");
    await packageWithMigrations(modules, "2.0.0", { "2.0.0": first }, options);
    const { loom } = await call("resolveLoom", target);
    await assert.rejects(
      server.startRun({ loom, input: {} }),
      reason("migration-required"),
    );
    await assert.rejects(call("migrateLoom", { loom: old.loom }), /changed/);
    const db = new DatabaseSync(join(dataDir, "system.sqlite"));
    db.exec(
      `CREATE TRIGGER abort_store BEFORE INSERT ON store_generations BEGIN SELECT RAISE(ABORT,'disk fault'); END`,
    );
    await assert.rejects(
      call("migrateLoom", { loom }),
      reason("migration-failed"),
    );
    db.exec("DROP TRIGGER abort_store");
    db.close();
    const { applied } = await call("migrateLoom", { loom });
    assert.deepEqual(applied, ["2.0.0"]);
    assert.deepEqual((await execute(server, loom)).result.value, [
      { key: "price", value: 12 },
    ]);
    await packageWithMigrations(
      modules,
      "3.0.0",
      { "1.5.0": first, "2.0.0": first },
      options,
    );
    const changed = await call("resolveLoom", target);
    await assert.rejects(
      call("migrateLoom", { loom: changed.loom }),
      reason("incompatible"),
    );
    await assert.rejects(
      server.startRun({ loom: changed.loom, input: {} }),
      reason("incompatible"),
    );
  }
});

test("a new Store starts at the installed schema; new nodes apply exactly once and failed imports leave no registration", async (t) => {
  const { dataDir, globalModulesDir, open } = await npmFixture(t);
  const server = await open();
  const call = client(server);
  const version = "2.0.0";
  await packageWithMigrations(globalModulesDir, version, {
    [version]: 'up(){throw Error("must not run for a new Store")}',
  });
  const dir = join(globalModulesDir, name);
  await writeFile(join(dir, "main.js"), "invalid");
  await assert.rejects(call("installLoom", { name, fromGlobal: true }));
  assert.deepEqual(await call("listInstallations", {}), []);
  await packageWithMigrations(globalModulesDir, version, {
    [version]: 'up(){throw Error("must not run twice")}',
  });
  const installed = await call("installLoom", { name, fromGlobal: true });
  assert.deepEqual(installed.store.applied, [version]);
  const { loom } = await call("resolveLoom", { name });
  assert.deepEqual((await execute(server, loom)).result.value, []);
  await execute(server, loom, "seed");
  await packageWithMigrations(globalModulesDir, "2.1.0", {
    [version]: 'up(){throw Error("must not run twice")}',
    "2.1.0": first,
  });
  const newer = await call("installLoom", { name, fromGlobal: true });
  await call("useLoom", { name, version: newer.version });
  assert.deepEqual(
    (await execute(server, (await call("resolveLoom", { name })).loom)).result
      .value,
    [{ key: "price", value: 12 }],
  );
  assert.equal(
    (await readdir(loomDirectory(dataDir, loomDataKey(loom)))).filter((p) =>
      p.endsWith(".sqlite"),
    ).length,
    2,
  );
  await chmod(join(installed.directory, "main.js"), 0o644);
  await writeFile(join(installed.directory, "main.js"), "invalid");
  await assert.rejects(call("resolveLoom", { name, version }));
});

test("a migration blocks only its own Store and a worker exit discards staged writes", {
  timeout: 20000,
}, async (t) => {
  const { root, globalModulesDir, open, dataDir } = await npmFixture(t);
  const kernel = await open();
  const call = client(kernel);
  await npmLoom(globalModulesDir, { name, version: "1.0.0", source });
  const { loom: original } = await call("acquireLoom", { name });
  const seeded = await execute(kernel, original, "seed");
  const unrelated = await npmLoom(globalModulesDir, {
    name: "other-inventory",
    source,
  });
  const { loom: other } = await call("resolveLoom", { directory: unrelated });
  const marker = join(root, "started");
  const release = join(root, "release");
  const version = "2.0.0";
  await packageWithMigrations(globalModulesDir, version, {
    [version]: `async up(store){
      const fs=await import("node:fs");
      await store.delete("legacy");
      fs.writeFileSync(${JSON.stringify(marker)},"ready");
      while(!fs.existsSync(${JSON.stringify(release)}))await new Promise(resolve=>setTimeout(resolve,10));
      process.exit(1);
    }`,
  });
  await call("installLoom", { name, fromGlobal: true });
  const failed = assert.rejects(call("useLoom", { name, version }), (error) => {
    assert.equal(error.details.reason, "migration-failed");
    assert.equal(error.details.version, version);
    return true;
  });
  try {
    await t.waitFor(() => readFile(marker), { timeout: 10000 });
    assert.equal(kernel.upgrades.impact().busy, true);
    assert.deepEqual((await call("resolveLoom", { name })).loom, original);
    await assert.rejects(
      call("startRun", { loom: original, input: {} }),
      reason("migration-in-progress"),
    );
    assert.deepEqual((await execute(kernel, other)).result.value, []);
  } finally {
    await writeFile(release, "exit");
    await failed;
  }
  assert.deepEqual(
    (await execute(kernel, original)).result.value,
    seeded.result.value,
  );
  const shared = loomDirectory(dataDir, loomDataKey(original));
  assert.deepEqual(
    (await readdir(shared)).filter((p) => p.endsWith(".sqlite")),
    ["store.sqlite"],
  );
  await kernel.stop();
  const reopened = await open();
  assert.deepEqual((await reopened.resolveLoom({ name })).loom, original);
  assert.deepEqual(
    (await execute(reopened, original)).result.value,
    seeded.result.value,
  );
});
