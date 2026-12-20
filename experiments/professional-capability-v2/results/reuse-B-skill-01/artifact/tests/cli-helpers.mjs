import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function newStore(t) {
  const directory = mkdtempSync(join(root, '.ledgerissue-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'nested', 'store.json');
}

function invoke(store, request, expectedStatus) {
  const raw = typeof request === 'string' ? request : JSON.stringify(request);
  const child = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', raw], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000
  });
  if (child.error) throw child.error;
  assert.equal(child.status, expectedStatus, child.stderr || child.stdout);
  // Parsing the entire stream also catches stray logging and multiple envelopes.
  return JSON.parse(child.stdout);
}

export function success(store, request) {
  const reply = invoke(store, request, 0);
  assert.ok(Object.hasOwn(reply, 'data'));
  assert.deepEqual(reply, { ok: true, data: reply.data });
  return reply.data;
}

export function rejected(store, request, code) {
  const reply = invoke(store, request, 1);
  assert.match(reply.error.message, /\S/);
  assert.deepEqual(reply, { ok: false, error: { code, message: reply.error.message } });
}

export function rejectedWithoutChange(store, request, code) {
  const before = readFileSync(store);
  rejected(store, request, code);
  assert.deepEqual(readFileSync(store), before);
}
