import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function newStore(t) {
  const dir = mkdtempSync(join(root, '.ledgerissue-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'new parent', 'issues.json');
}

export function invoke(store, request, expectedStatus) {
  const raw = typeof request === 'string' ? request : JSON.stringify(request);
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', raw], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
  assert.ok(result.stdout.trim(), result.stderr || 'Expected a JSON response on stdout');
  return JSON.parse(result.stdout);
}

export function success(store, request, data) {
  assert.deepEqual(invoke(store, request, 0), { ok: true, data });
}

export function failure(store, request, code) {
  const response = invoke(store, request, 1);
  assert.equal(typeof response.error?.message, 'string');
  assert.deepEqual(response, { ok: false, error: { code, message: response.error.message } });
}

export function rejectUnchanged(store, request, code, expectedSnapshot) {
  const bytes = readFileSync(store);
  failure(store, request, code);
  assert.deepEqual(readFileSync(store), bytes);
  success(store, { action: 'export' }, expectedSnapshot);
}
