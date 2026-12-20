import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));

export function issue(id, title, fields = {}) {
  return { id, title, status: 'open', priority: 'normal', dependsOn: [], ...fields };
}

export function newStore(t) {
  const dir = mkdtempSync(join(root, 'tests', '.ledgerissue-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'nested directory', 'issues.json');
}

export function invoke(store, request) {
  const raw = typeof request === 'string' ? request : JSON.stringify(request);
  const result = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', raw], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000
  });
  assert.ifError(result.error);
  assert.ok(result.stdout.trim(), `CLI exited ${result.status} with empty stdout.\n${result.stderr}`);
  return { status: result.status, body: JSON.parse(result.stdout) };
}

export function expectSuccess(store, request, data) {
  assert.deepEqual(invoke(store, request), { status: 0, body: { ok: true, data } });
}

export function expectError(store, request, code) {
  const response = invoke(store, request);
  const message = response.body?.error?.message;
  assert.equal(typeof message, 'string');
  assert.ok(message.trim().length > 0);
  assert.deepEqual(response, { status: 1, body: { ok: false, error: { code, message } } });
}

export async function invokeAsync(store, request) {
  const { stdout } = await run(process.execPath, ['src/cli.mjs', '--store', store, '--request', JSON.stringify(request)], {
    cwd: root, timeout: 15000
  });
  const body = JSON.parse(stdout);
  assert.deepEqual(body, { ok: true, data: body.data });
  return body.data;
}
