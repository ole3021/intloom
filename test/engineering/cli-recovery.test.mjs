import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  recoveryHostPid,
  waitForRunFinished,
} from "../e2e/npm/fixtures/cli-recovery.mjs";

test("CLI recovery identifies the host and observes settlement across an exclusive write", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "intloom-recovery-"));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const service = { status: "ready", instanceId: "current", port: 1234 };
  const endpoint = join(dataDir, "runtime.json");
  const { instanceId, port } = service;
  writeFileSync(
    endpoint,
    JSON.stringify({ instanceId, port, pid: process.pid }),
  );
  using writer = new DatabaseSync(join(dataDir, "system.sqlite"));
  writer.exec(`
    CREATE TABLE runs (run_id TEXT PRIMARY KEY, phase TEXT);
    INSERT INTO runs VALUES ('target', 'running');
    BEGIN EXCLUSIVE;
    UPDATE runs SET phase='finished' WHERE run_id='target';
  `);

  assert.equal(recoveryHostPid(dataDir, service), process.pid);
  assert.throws(() =>
    recoveryHostPid(dataDir, { ...service, instanceId: "old" }),
  );
  assert.throws(() => recoveryHostPid(dataDir, { ...service, port: 4321 }));
  writeFileSync(endpoint, JSON.stringify({ instanceId, port, pid: 0 }));
  assert.throws(() => recoveryHostPid(dataDir, service));

  const finished = waitForRunFinished(t, dataDir, "target");
  writer.exec("COMMIT");
  await finished;
});
