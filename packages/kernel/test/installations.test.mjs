import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import {
  readdir,
  readFile,
  rename,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { npmFixture, npmLoom } from "./fixtures/npm.mjs";
import { runtimeFixture } from "./fixtures/runtime.mjs";

test("npm Runs use the installed files and keep their history after the package is removed", async (t) => {
  const { root, globalModulesDir, dataDir, open } = await npmFixture(t);
  const name = "@fixture/standalone";
  const directory = await npmLoom(globalModulesDir, { name });
  const kernel = await open();
  const { loom } = await kernel.resolveLoom({ name });
  const { runId } = await kernel.startRun({ loom, input: {} });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.equal(loom.directory, directory);
  assert.deepEqual((await kernel.getRun(runId)).loom, loom);
  const { version } = loom;
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.deepEqual(execution.package, { name, version });
  const local = await kernel.resolveLoom({ directory });
  const other = await kernel.startRun({ loom: local.loom, input: {} });
  assert.equal((await kernel.waitRun(other.runId)).value.count, 1);
  assert.equal(result.value.count, 1);
  await kernel.stop();
  const files = await readdir(dataDir, { recursive: true });
  assert.ok(files.includes(`builds/${loom.installationId}/loom/loom.json`));
  const db = new DatabaseSync(join(dataDir, "system.sqlite"), {
    readOnly: true,
  });
  try {
    assert.equal(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE name='installations'")
        .get(),
      undefined,
    );
  } finally {
    db.close();
  }

  await rename(directory, join(root, "removed-package"));
  const reopened = await open();
  assert.deepEqual((await reopened.getRun(runId)).loom, loom);
  assert.deepEqual(await reopened.getRunResult(runId), {
    status: "ready",
    result,
  });
  assert.deepEqual(
    await reopened.getExecution(execution.executionId),
    execution,
  );
  assert.ok(
    (await reopened.listHistory(runId)).some(
      (entry) => entry.type === "finished",
    ),
  );
  await assert.rejects(reopened.startRun({ loom, input: {} }), {
    type: "load",
  });
  await assert.rejects(
    reopened.startRun({ loom: { name, version }, input: {} }),
    { type: "validation" },
  );
  assert.equal((await reopened.listRuns()).entries.length, 2);
});

test("format 4 builds require a rebuild even with the current Loom protocol", async (t) => {
  const { directory, kernel, start } = await runtimeFixture(t);
  const path = join(directory, "loom.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  manifest.artifact.formatVersion = 4;
  const { definition } = manifest.entries.main;
  definition.requiredModels = definition.requiredPurposes;
  delete definition.requiredPurposes;
  const original = JSON.stringify(manifest);
  await writeFile(path, original);
  const error = {
    type: "load",
    message: /Rebuild.*format 5/,
    details: { reason: "unsupported-build-format", supported: [5] },
  };
  await assert.rejects(kernel.resolveLoom({ directory }), error);
  await assert.rejects(start(), error);
  assert.deepEqual((await kernel.listRuns()).entries, []);
  assert.equal(await readFile(path, "utf8"), original);
});

test("loading a local build checks its package identity and referenced resources in place", async (t) => {
  const { root, directory, kernel } = await runtimeFixture(t);
  const manifestPath = join(directory, "loom.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await writeFile(
    manifestPath,
    JSON.stringify({
      ...manifest,
      package: { ...manifest.package, version: "2.0.0" },
    }),
  );
  await seal(directory);
  await assert.rejects(kernel.resolveLoom({ directory }), (error) =>
    /identity/.test(error.cause.message),
  );
  await writeFile(join(root, "outside.txt"), "outside");
  await symlink("../outside.txt", join(directory, "outside"));
  await writeFile(
    manifestPath,
    JSON.stringify({ ...manifest, resources: ["outside"] }),
  );
  await seal(directory);
  await assert.rejects(kernel.resolveLoom({ directory }), (error) =>
    /leaves its package/.test(error.cause.message),
  );
});
