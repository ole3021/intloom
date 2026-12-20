import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const cli = join(root, 'src', 'cli.mjs');

export function freshStore(t) {
  const directory = mkdtempSync(join(root, '.ledgerissue-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'nested', 'data', 'ledger.json');
}

// Strings are passed verbatim so malformed JSON reaches the real CLI.
export function invoke(store, request, expectedExit = 0) {
  const input = typeof request === 'string' ? request : JSON.stringify(request);
  const result = spawnSync(process.execPath, [cli, '--store', store, '--request', input], {
    cwd: root, encoding: 'utf8', timeout: 15_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedExit, result.stderr || result.stdout);
  assert.ok(result.stdout.trim(), result.stderr || 'Expected a JSON response on stdout');
  return JSON.parse(result.stdout);
}

export function success(store, request) {
  const response = invoke(store, request);
  assert.deepEqual(Object.keys(response).sort(), ['data', 'ok']);
  assert.equal(response.ok, true);
  return response.data;
}

export function expectError(store, request, code) {
  const response = invoke(store, request, 1);
  const message = response?.error?.message;
  assert.equal(typeof message, 'string');
  assert.ok(message.trim().length > 0);
  assert.deepEqual(response, { ok: false, error: { code, message } });
}

export function expectUnchangedError(store, request, code) {
  const before = readFileSync(store);
  expectError(store, request, code);
  assert.deepEqual(readFileSync(store), before);
}
