import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function fixture(t) {
  const dir = mkdtempSync(join(root, '.ledgerissue-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A string supplies raw request text so malformed JSON reaches the public parser.
export function invoke(store, request, expectedError) {
  const json = typeof request === 'string' ? request : JSON.stringify(request);
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', json], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedError ? 1 : 0, result.stderr || result.stdout);
  assert.ok(result.stdout.trim(), result.stderr || 'CLI produced empty stdout');
  const reply = JSON.parse(result.stdout);
  if (expectedError) {
    assert.equal(typeof reply.error?.message, 'string');
    assert.ok(reply.error.message.trim());
    assert.deepEqual(reply, { ok: false, error: { code: expectedError, message: reply.error.message } });
  } else {
    assert.ok(Object.hasOwn(reply, 'data'));
    assert.deepEqual(reply, { ok: true, data: reply.data });
    return reply.data;
  }
}

export function assertRejectedWithoutChange(store, request, code) {
  const bytes = readFileSync(store);
  const snapshot = invoke(store, { action: 'export' });
  invoke(store, request, code);
  assert.deepEqual(readFileSync(store), bytes);
  assert.deepEqual(invoke(store, { action: 'export' }), snapshot);
}
