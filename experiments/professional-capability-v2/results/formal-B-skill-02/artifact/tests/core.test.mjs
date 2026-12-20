import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { failure, invoke, newStore, root, success } from './support.mjs';

const first = { id: 'I0001', title: 'Plan', status: 'open', priority: 'normal', dependsOn: [] };

test('the standalone ESM CLI can add and list from a fresh workspace without a package install', t => {
  const store = newStore(t);
  const cwd = dirname(dirname(store));
  cpSync(join(root, 'src'), join(cwd, 'src'), { recursive: true });
  copyFileSync(join(root, 'package.json'), join(cwd, 'package.json'));
  assert.equal(existsSync(join(cwd, 'node_modules')), false);
  function run(request) {
    const args = ['src/cli.mjs', '--store', store, '--request', JSON.stringify(request)];
    return JSON.parse(execFileSync(process.execPath, args, { cwd, encoding: 'utf8' }));
  }
  assert.deepEqual(run({ action: 'add', title: 'Plan' }), { ok: true, data: first });
  assert.deepEqual(run({ action: 'list' }), { ok: true, data: [{ ...first, blocked: false }] });
});

test('read-only requests leave a missing parent absent and errors use the CLI envelope', t => {
  const store = newStore(t);
  success(store, { action: 'list' }, []);
  for (const request of ['{', null, [], 42, {}, { action: 'unknown' },
    { action: 'list', status: 'closed' }, { action: 'list', priority: null },
    { action: 'list', query: 3, unrelated: true }]) {
    failure(store, request, 'INVALID_INPUT');
  }
  assert.equal(existsSync(dirname(store)), false);
});

test('add and update trim boundary-length titles and support every status and priority', t => {
  const store = newStore(t);
  const long = '🐛'.repeat(120);
  const fields = [
    { title: 'A', status: 'open', priority: 'low' },
    { title: long, status: 'done', priority: 'high' },
    { title: 'Review', status: 'in_progress', priority: 'normal' }
  ];
  for (const [index, values] of fields.entries()) {
    const changes = { ...values, title: '  ' + values.title + '  ', dependsOn: [] };
    const id = ['I0001', 'I0002', 'I0003'][index];
    success(store, { action: 'add', ...changes }, { ...first, ...values, id });
    success(store, { action: 'update', id: first.id, changes }, { ...first, ...values });
  }
});

test('invalid known fields, missing targets and mixed valid/invalid edits preserve stored bytes', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: '  Plan  ', unrelated: true }, first);
  const bytes = readFileSync(store);
  for (const invalid of [
    { title: ' \t' }, { title: 42 }, { title: 'x'.repeat(121) },
    { status: null }, { status: 'review' }, { priority: null }, { priority: 'urgent' },
    { dependsOn: null }, { dependsOn: [3] }, { dependsOn: [first.id, first.id] }
  ]) {
    const changes = { title: 'Different title', unrelated: true, ...invalid };
    failure(store, { action: 'add', ...changes }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), bytes);
    failure(store, { action: 'update', id: first.id, changes }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), bytes);
  }
  for (const changes of [null, [], 'done']) {
    failure(store, { action: 'update', id: first.id, changes }, 'INVALID_INPUT');
  }
  for (const action of ['update', 'delete']) {
    failure(store, { action, id: 7, changes: {} }, 'INVALID_INPUT');
    failure(store, { action, id: 'I9999', changes: {} }, 'NOT_FOUND');
    assert.deepEqual(readFileSync(store), bytes);
  }
  success(store, { action: 'list' }, [{ ...first, blocked: false }]);
  success(store, { action: 'add', title: 'Next' }, { ...first, id: 'I0002', title: 'Next' });
});

test('list combines optional filters and sorts numerically across the four-digit boundary', t => {
  const store = newStore(t);
  const issues = [
    { ...first, title: 'Rebuild PARSER', priority: 'high' },
    { ...first, id: 'I0002', title: 'Parser docs', status: 'in_progress', priority: 'high' },
    { ...first, id: 'I9999', title: 'Trace parser', priority: 'low' },
    { ...first, id: 'I10000', title: 'Deploy', priority: 'high' }
  ];
  mkdirSync(dirname(store), { recursive: true });
  writeFileSync(store, JSON.stringify({ version: 1, issues: issues.toReversed(), nextId: 10001 }));
  const cases = [
    [{}, [0, 1, 2, 3]],
    [{ status: 'open' }, [0, 2, 3]],
    [{ priority: 'high' }, [0, 1, 3]],
    [{ query: 'ArSe' }, [0, 1, 2]],
    [{ status: 'open', priority: 'high', query: 'ArSe' }, [0]],
    [{ status: 'done', query: 'parser' }, []]
  ];
  for (const [filters, indices] of cases) {
    success(store, { action: 'list', ...filters }, indices.map(i => ({ ...issues[i], blocked: false })));
  }
});

test('deleting the highest ID or emptying the tracker preserves the allocation counter', t => {
  const store = newStore(t);
  const add = id => success(store, { action: 'add', title: first.title }, { ...first, id });
  const remove = id => success(store, { action: 'delete', id }, { deleted: id });
  add('I0001');
  add('I0002');
  remove('I0002');
  add('I0003');
  remove('I0001');
  remove('I0003');
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, issues: [], nextId: 4 });
  success(store, { action: 'export' }, { version: 1, nextId: 4, issues: [] });
  add('I0004');
});

test('a reader holding the old store sees its entire snapshot after an atomic update', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: first.title }, first);
  const oldBytes = readFileSync(store);
  const fd = openSync(store, 'r');
  try {
    const updated = { ...first, priority: 'high' };
    success(store, { action: 'update', id: first.id, changes: { priority: 'high' } }, updated);
    assert.deepEqual(readFileSync(fd), oldBytes);
    assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, issues: [updated], nextId: 2 });
  } finally {
    closeSync(fd);
  }
});

test('long store filenames can be created and updated through the 255-byte limit', t => {
  const dir = dirname(newStore(t));
  for (const length of [234, 235, 255]) {
    const store = join(dir, 'x'.repeat(length - 5) + '.json');
    success(store, { action: 'add', title: first.title }, first);
    const updated = { ...first, status: 'done' };
    success(store, { action: 'update', id: first.id, changes: { status: 'done' } }, updated);
    success(store, { action: 'export' }, { version: 1, nextId: 2, issues: [updated] });
  }
});

test('a POSIX store path can traverse a symlink followed by its parent', { skip: process.platform === 'win32' }, t => {
  const dir = dirname(dirname(newStore(t)));
  const target = join(dir, 'region', 'child');
  mkdirSync(target, { recursive: true });
  const link = join(dir, 'shortcut');
  symlinkSync(target, link);
  // Preserve the '..' for filesystem resolution through the symlink.
  const store = [link, '..', 'data', 'issues.json'].join(sep);
  success(store, { action: 'add', title: first.title }, first);
  success(join(dir, 'region', 'data', 'issues.json'), { action: 'list' }, [{ ...first, blocked: false }]);
  assert.equal(existsSync(join(dir, 'data')), false);
});

test('corrupt syntax or invalid stored fields survive every implemented action', t => {
  const store = newStore(t);
  mkdirSync(dirname(store), { recursive: true });
  const invalidUtf8 = Buffer.from(JSON.stringify({ version: 1, nextId: 2, issues: [first] }));
  invalidUtf8[invalidUtf8.indexOf('Plan')] = 0xff;
  for (const contents of ['{"incomplete":', 'null', invalidUtf8, JSON.stringify({ version: 1, nextId: 1, issues: [first] }),
    JSON.stringify({ version: 1, nextId: 2, issues: [{ ...first, priority: 'urgent' }] }),
    JSON.stringify({ version: 1, nextId: 2, issues: [{ ...first, dependsOn: [first.id] }] })]) {
    writeFileSync(store, contents);
    for (const request of [{ action: 'list' }, { action: 'export' }, { action: 'add', title: 'Attempt' },
      { action: 'import', data: { version: 1, nextId: 1, issues: [] } },
      { action: 'update', id: first.id, changes: { title: 'Attempt' } }, { action: 'delete', id: first.id }]) {
      failure(store, request, 'CORRUPT_STORE');
      assert.deepEqual(readFileSync(store), Buffer.from(contents));
    }
  }
});

test('overlapping writers allocate distinct IDs and every successful add survives', async t => {
  const store = newStore(t);
  const run = promisify(execFile);
  const titles = Array.from({ length: 12 }, (_, i) => 'Issue ' + i);
  const added = await Promise.all(titles.map(async title => {
    const { stdout } = await run(process.execPath, ['src/cli.mjs', '--store', store, '--request',
      JSON.stringify({ action: 'add', title })], { cwd: root, timeout: 10000 });
    const result = JSON.parse(stdout);
    assert.equal(result.ok, true);
    assert.equal(result.data.title, title);
    return result.data;
  }));
  const rows = invoke(store, { action: 'list' }, 0).data;
  assert.deepEqual(rows.map(row => row.id), titles.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  assert.deepEqual(rows, added.sort((a, b) => a.id.localeCompare(b.id)).map(issue => ({ ...issue, blocked: false })));
});
