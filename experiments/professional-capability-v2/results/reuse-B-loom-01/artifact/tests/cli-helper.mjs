import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function newStore(t) {
  const dir = mkdtempSync(join(root, '.ledgerissue-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'release data', 'nested', 'store.json');
}

function run(store, request, exitCode) {
  const input = typeof request === 'string' ? request : JSON.stringify(request);
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', input], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, exitCode, result.stderr || result.stdout);
  assert.ok(result.stdout.trim(), result.stderr || 'CLI returned empty stdout');
  return JSON.parse(result.stdout);
}

export function success(store, request) {
  const reply = run(store, request, 0);
  assert.deepEqual(Object.keys(reply).sort(), ['data', 'ok']);
  assert.equal(reply.ok, true);
  return reply.data;
}

export function failure(store, request, code) {
  const reply = run(store, request, 1);
  assert.deepEqual(Object.keys(reply).sort(), ['error', 'ok']);
  assert.equal(reply.ok, false);
  assert.deepEqual(Object.keys(reply.error).sort(), ['code', 'message']);
  assert.equal(reply.error.code, code);
  assert.equal(typeof reply.error.message, 'string');
  assert.ok(reply.error.message.trim().length > 0);
}
