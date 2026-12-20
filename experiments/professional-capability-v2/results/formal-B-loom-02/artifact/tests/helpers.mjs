import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));

export function fixture(t, ...parents) {
  const directory = mkdtempSync(join(project, '.ledgerissue-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, ...parents, 'store with spaces.json');
}

function invoke(store, request, expectedStatus) {
  // A string is raw argv input, allowing malformed JSON to reach the CLI.
  const argument = typeof request === 'string' ? request : JSON.stringify(request);
  const run = spawnSync(process.execPath, [
    'src/cli.mjs', '--store', store, '--request', argument,
  ], { cwd: project, encoding: 'utf8', timeout: 10_000 });

  if (run.error) throw run.error;
  assert.equal(run.signal, null);
  assert.equal(run.status, expectedStatus, run.stderr || run.stdout);
  assert.ok(run.stdout.trim(), run.stderr || 'Expected a JSON response on stdout');
  return JSON.parse(run.stdout);
}

export function success(store, request) {
  const reply = invoke(store, request, 0);
  assert.deepEqual(Object.keys(reply).sort(), ['data', 'ok']);
  assert.equal(reply.ok, true);
  return reply.data;
}

export function failure(store, request, code) {
  const reply = invoke(store, request, 1);
  assert.equal(typeof reply.error?.message, 'string');
  assert.deepEqual(reply, { ok: false, error: { code, message: reply.error.message } });
}
