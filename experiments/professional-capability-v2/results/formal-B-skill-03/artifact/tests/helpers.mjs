import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const project = fileURLToPath(new URL('../', import.meta.url));

export function makeFixture(t) {
  const directory = mkdtempSync(join(project, '.ledgerissue-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

export function runArgs(args) {
  const result = spawnSync(process.execPath, ['src/cli.mjs', ...args], {
    cwd: project,
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.ok(result.stdout.trim(), `Expected CLI JSON on stdout. Exit ${result.status}.\n${result.stderr}`);
  return { status: result.status, body: JSON.parse(result.stdout) };
}

function run(store, request) {
  const json = typeof request === 'string' ? request : JSON.stringify(request);
  return runArgs(['--store', store, '--request', json]);
}

export function expectSuccess(store, request, data) {
  const result = run(store, request);
  assert.deepEqual(result, { status: 0, body: { ok: true, data } });
  return result.body.data;
}

export function expectError(store, request, code) {
  const { status, body } = run(store, request);
  assert.equal(status, 1);
  assert.equal(typeof body.error?.message, 'string');
  assert.ok(body.error.message.trim());
  assert.deepEqual(body, { ok: false, error: { code, message: body.error.message } });
}
