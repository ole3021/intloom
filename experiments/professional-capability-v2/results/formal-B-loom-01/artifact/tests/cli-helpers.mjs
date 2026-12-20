import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const project = fileURLToPath(new URL('../', import.meta.url));

export function issue(id, title, fields = {}) {
  return { id, title, status: 'open', priority: 'normal', dependsOn: [], ...fields };
}

export function freshStore(t) {
  const dir = mkdtempSync(join(project, '.ledgerissue-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'nested', 'db', 'issues.json');
}

export function invoke(store, request, expectedStatus) {
  const raw = typeof request === 'string' ? request : JSON.stringify(request);
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', raw], {
    cwd: project,
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
  assert.ok(result.stdout.trim(), result.stderr || 'CLI produced no response');
  return JSON.parse(result.stdout);
}

export function expectSuccess(store, request, data) {
  assert.deepEqual(invoke(store, request, 0), { ok: true, data });
}

export function expectError(store, request, code) {
  const response = invoke(store, request, 1);
  assert.equal(typeof response.error?.message, 'string');
  assert.deepEqual(response, { ok: false, error: { code, message: response.error.message } });
}
