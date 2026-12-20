import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fixture, invoke, root } from './cli-helpers.mjs';

const run = promisify(execFile);

test('simultaneous writers each commit a distinct issue and counter value', async (t) => {
  const store = join(fixture(t), 'shared', 'issues.json');
  const titles = Array.from({ length: 16 }, (_, index) => 'Job ' + index);
  const replies = await Promise.all(titles.map(async title => {
    const { stdout } = await run(process.execPath, [
      'src/cli.mjs', '--store', store, '--request', JSON.stringify({ action: 'add', title })
    ], { cwd: root, timeout: 10000 });
    const reply = JSON.parse(stdout);
    assert.equal(reply.ok, true);
    assert.equal(reply.data.title, title);
    return reply.data;
  }));
  const ordered = replies.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(ordered.map(i => i.id), titles.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  assert.deepEqual(invoke(store, { action: 'list' }), ordered.map(i => ({ ...i, blocked: false })));
  assert.equal(JSON.parse(readFileSync(store)).nextId, titles.length + 1);
});

test('a killed writer releases the lock and preserves its predecessor', (t) => {
  const store = join(fixture(t), 'issues.json');
  invoke(store, { action: 'add', title: 'Keep' });
  const before = readFileSync(store);
  const killed = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { writeSync } from 'node:fs';
    import { mutateStore } from './src/store.mjs';
    mutateStore(process.argv[1], state => {
      state.issues.length = 0;
      writeSync(1, 'holding lock');
      process.kill(process.pid, 'SIGKILL');
    });
  `, store], { cwd: root, timeout: 5000, encoding: 'utf8' });
  if (killed.error) throw killed.error;
  assert.equal(killed.stdout, 'holding lock');
  if (process.platform === 'win32') assert.notEqual(killed.status, 0);
  else assert.equal(killed.signal, 'SIGKILL');
  assert.deepEqual(readFileSync(store), before);
  assert.equal(invoke(store, { action: 'add', title: 'Next' }).id, 'I0002');
});
