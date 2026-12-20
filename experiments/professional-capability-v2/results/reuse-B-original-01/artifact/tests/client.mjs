import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function client(t) {
  const directory = mkdtempSync(join(root, '.ledgerissue-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = join(directory, 'nested', 'issues.json');

  function request(input, expectedExit) {
    const json = typeof input === 'string' ? input : JSON.stringify(input);
    const child = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', json], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5000
    });
    if (child.error) throw child.error;
    assert.equal(child.status, expectedExit, child.stderr || child.stdout);
    assert.ok(child.stdout.trim(), child.stderr || 'CLI stdout was empty');
    return JSON.parse(child.stdout);
  }

  return {
    store,
    success(input) {
      const result = request(input, 0);
      assert.ok(Object.hasOwn(result, 'data'));
      assert.deepEqual(result, { ok: true, data: result.data });
      return result.data;
    },
    failure(input, code) {
      const result = request(input, 1);
      assert.equal(typeof result.error?.message, 'string');
      assert.ok(result.error.message.trim());
      assert.deepEqual(result, { ok: false, error: { code, message: result.error.message } });
    }
  };
}
