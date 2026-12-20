import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { expectError, freshStore, invoke, project } from './cli-helpers.mjs';

test('writers accept a full-length filename and a deeply nested store path', t => {
  const dir = dirname(freshStore(t));
  const deep = Array(6).fill('nested-'.repeat(14));
  for (const store of [join(dir, 's'.repeat(250) + '.json'), join(dir, ...deep, 'issues.json')]) {
    const { data } = invoke(store, { action: 'add', title: 'First' }, 0);
    assert.equal(data.id, 'I0001');
    assert.deepEqual(invoke(store, { action: 'export' }, 0).data, { version: 1, nextId: 2, issues: [data] });
  }
});

test('an open file sees the old snapshot across an atomic update', t => {
  const store = freshStore(t);
  const { data: original } = invoke(store, { action: 'add', title: 'Before' }, 0);
  const old = openSync(store, 'r');
  t.after(() => closeSync(old));
  const { data: updated } = invoke(store, { action: 'update', id: original.id, changes: { title: 'After' } }, 0);
  assert.deepEqual(JSON.parse(readFileSync(old)), { version: 1, nextId: 2, issues: [original] });
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: 2, issues: [updated] });
});

test('invalid JSON and inconsistent stored records survive rejected reads and writes byte for byte', t => {
  const store = freshStore(t);
  mkdirSync(dirname(store), { recursive: true });
  const issue = { id: 'I0001', title: 'Keep', status: 'open', priority: 'high', dependsOn: [] };
  const invalidUtf8 = Buffer.from(JSON.stringify({ version: 1, nextId: 2, issues: [issue] }));
  invalidUtf8[invalidUtf8.indexOf('Keep')] = 0xff;
  const selfEdge = { ...issue, dependsOn: [issue.id] };
  for (const bytes of [
    '{"issues":', 'null', JSON.stringify({ version: 1, nextId: 1, issues: [issue] }), invalidUtf8,
    JSON.stringify({ version: 1, nextId: 2, issues: [selfEdge] }),
  ]) {
    writeFileSync(store, bytes);
    for (const request of [
      { action: 'list' }, { action: 'export' }, { action: 'add', title: 'New' },
      { action: 'import', data: { version: 1, nextId: 1, issues: [] } },
      { action: 'update', id: issue.id, changes: { title: 'New' } }, { action: 'delete', id: issue.id },
    ]) {
      expectError(store, request, 'CORRUPT_STORE');
      assert.deepEqual(readFileSync(store), Buffer.from(bytes));
    }
  }
});

async function addConcurrently(store, titles) {
  const run = promisify(execFile);
  const results = await Promise.allSettled(titles.map(title => run(process.execPath, [
    'src/cli.mjs', '--store', store, '--request', JSON.stringify({ action: 'add', title }),
  ], { cwd: project, timeout: 15_000 })));
  return results.map(result => {
    if (result.status === 'rejected') throw result.reason;
    const response = JSON.parse(result.value.stdout);
    assert.equal(response.ok, true);
    return response.data;
  });
}

test('concurrent CLI writers retain each issue and allocate distinct contiguous IDs', async t => {
  const store = freshStore(t);
  const titles = Array.from({ length: 12 }, (_, i) => 'Concurrent ' + i);
  const added = await addConcurrently(store, titles);
  const listed = invoke(store, { action: 'list' }, 0).data;
  assert.deepEqual(listed.map(issue => issue.id), titles.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  assert.deepEqual(listed.map(issue => issue.title).sort(), [...titles].sort());
  assert.deepEqual(listed, added.sort((a, b) => a.id.localeCompare(b.id)).map(issue => ({ ...issue, blocked: false })));
});

test('competing writers recover after process termination without losing the original snapshot', async t => {
  const store = freshStore(t);
  invoke(store, { action: 'add', title: 'First' }, 0);
  const before = readFileSync(store);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { mutateStore } from './src/store.mjs';
    mutateStore(process.argv[1], state => {
      state.issues.length = 0;
      process.exit(23);
    });
  `, store], { cwd: project, encoding: 'utf8', timeout: 10_000 });
  assert.ifError(child.error);
  assert.equal(child.status, 23, child.stderr);
  assert.deepEqual(readFileSync(store), before);
  const added = await addConcurrently(store, ['Second', 'Third', 'Fourth', 'Fifth']);
  const issues = invoke(store, { action: 'list' }, 0).data;
  assert.deepEqual(issues.map(issue => issue.id), ['I0001', 'I0002', 'I0003', 'I0004', 'I0005']);
  assert.equal(issues[0].title, 'First');
  assert.deepEqual(issues.slice(1), added.sort((a, b) => a.id.localeCompare(b.id))
    .map(issue => ({ ...issue, blocked: false })));
});
