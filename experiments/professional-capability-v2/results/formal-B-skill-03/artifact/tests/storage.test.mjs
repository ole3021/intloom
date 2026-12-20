import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  closeSync, existsSync, openSync, readFileSync, readdirSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { expectError, expectSuccess, makeFixture, project } from './helpers.mjs';

const exec = promisify(execFile);
const first = { id: 'I0001', title: 'First', status: 'open', priority: 'normal', dependsOn: [] };

test('a store with a 255-byte filename persists across mutations', t => {
  const store = join(makeFixture(t), 'a'.repeat(250) + '.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const done = { ...first, status: 'done' };
  expectSuccess(store, { action: 'update', id: first.id, changes: { status: 'done' } }, done);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [done] });
});

test('each mutation replaces the JSON file while open descriptors retain the prior snapshot', t => {
  const store = join(makeFixture(t), 'deep', 'new parent', 'issues.json');
  expectSuccess(store, { action: 'list' }, []);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 1, issues: [] });
  assert.equal(existsSync(dirname(store)), false);
  expectSuccess(store, { action: 'add', title: ' First ' }, first);
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: 2, issues: [first] });

  function replace(request, expectedResult, nextId, issues) {
    const oldBytes = readFileSync(store);
    const reader = openSync(store, 'r');
    try {
      expectSuccess(store, request, expectedResult);
      assert.deepEqual(readFileSync(reader), oldBytes);
      assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId, issues });
      expectSuccess(store, { action: 'export' }, { version: 1, nextId, issues });
    } finally {
      closeSync(reader);
    }
  }
  const second = { ...first, id: 'I0002', title: 'Second' };
  const done = { ...first, status: 'done' };
  replace({ action: 'add', title: second.title }, second, 3, [first, second]);
  replace({ action: 'update', id: first.id, changes: { status: 'done' } }, done, 3, [done, second]);
  replace({ action: 'delete', id: second.id }, { deleted: second.id }, 3, [done]);
  const data = { version: 1, nextId: 19, issues: [second] };
  replace({ action: 'import', data }, { imported: 1 }, data.nextId, data.issues);
  assert.ok(readdirSync(dirname(store)).every(name => !name.endsWith('.tmp')));
});

test('failed requests preserve the entire snapshot including the next ID', t => {
  const store = join(makeFixture(t), 'store.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const before = readFileSync(store);
  for (const [request, code] of [
    ['{"action":', 'INVALID_INPUT'],
    [{ action: 'add', title: 'Attempt', priority: null }, 'INVALID_INPUT'],
    [{ action: 'update', id: first.id, changes: { title: 'Edited', status: 'invalid' } }, 'INVALID_INPUT'],
    [{ action: 'delete', id: 'I0002' }, 'NOT_FOUND'],
    [{ action: 'import', data: { version: 1, nextId: 1, issues: [first] } }, 'INVALID_INPUT'],
  ]) {
    expectError(store, request, code);
    assert.deepEqual(readFileSync(store), before);
    expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [first] });
  }
  expectSuccess(store, { action: 'add', title: first.title }, { ...first, id: 'I0002' });
});

test('reads and mutations preserve malformed JSON, invalid counters and broken stored graphs', t => {
  const store = join(makeFixture(t), 'store.json');
  const cycle = { ...first, dependsOn: [first.id] };
  for (const contents of ['{"version":', 'null', JSON.stringify({ version: 1, nextId: 1, issues: [first] }),
    JSON.stringify({ version: 1, nextId: 2, issues: [cycle] })]) {
    writeFileSync(store, contents);
    for (const request of [{ action: 'list' }, { action: 'add', title: 'Attempt' }, { action: 'export' },
      { action: 'import', data: { version: 1, nextId: 1, issues: [] } },
      { action: 'update', id: first.id, changes: { title: 'Attempt' } }, { action: 'delete', id: first.id }]) {
      expectError(store, request, 'CORRUPT_STORE');
      assert.equal(readFileSync(store, 'utf8'), contents);
    }
  }
});

test('an interrupted writer releases its lock and preserves the last committed JSON', async t => {
  const store = join(makeFixture(t), 'store.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const before = readFileSync(store);
  const transaction = `
    import { mutateStore } from './src/store.mjs';
    import { writeSync } from 'node:fs';
    mutateStore(process.argv[1], state => {
      state.issues.length = 0;
      writeSync(1, 'locked');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    });
  `;
  const writer = spawn(process.execPath, ['--input-type=module', '-e', transaction, store],
    { cwd: project, timeout: 10000, killSignal: 'SIGKILL' });
  const exited = once(writer, 'exit');
  try {
    const ready = await writer.stdout[Symbol.asyncIterator]().next();
    assert.equal(ready.value?.toString(), 'locked');
  } finally {
    writer.kill('SIGKILL');
    await exited;
  }
  assert.deepEqual(readFileSync(store), before);
  expectSuccess(store, { action: 'add', title: 'After restart' }, { ...first, id: 'I0002', title: 'After restart' });
});

test('simultaneous CLI writers persist every issue with a distinct sequential ID', async t => {
  const store = join(makeFixture(t), 'new directory', 'store.json');
  const requests = Array.from({ length: 12 }, (_, n) => ({ action: 'add', title: 'Issue ' + n }));
  const results = await Promise.allSettled(requests.map(async request => {
    const { stdout } = await exec(process.execPath, ['src/cli.mjs', '--store', store, '--request',
      JSON.stringify(request)], { cwd: project, timeout: 10000 });
    const response = JSON.parse(stdout);
    assert.equal(response.ok, true);
    assert.equal(response.data.title, request.title);
    return response.data;
  }));
  const rows = results.map(result => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  }).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(rows.map(row => row.id), requests.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  expectSuccess(store, { action: 'list' }, rows.map(issue => ({ ...issue, blocked: false })));
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: rows.length + 1, issues: rows });
});
