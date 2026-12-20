import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { client } from './client.mjs';

test('first read leaves missing parents alone and deletion never resets the counter', t => {
  const cli = client(t);
  assert.deepEqual(cli.success({ action: 'list' }), []);
  assert.equal(existsSync(dirname(cli.store)), false);
  const add = title => cli.success({ action: 'add', title }).id;
  const remove = id => assert.deepEqual(cli.success({ action: 'delete', id }), { deleted: id });
  assert.equal(add('A'), 'I0001');
  assert.equal(add('B'), 'I0002');
  remove('I0002');
  assert.equal(add('C'), 'I0003');
  remove('I0001');
  remove('I0003');
  assert.deepEqual(cli.success({ action: 'list' }), []);
  assert.equal(add('D'), 'I0004');
});

test('all mutable fields survive partial updates and references protect a prerequisite', t => {
  const cli = client(t);
  const a = cli.success({ action: 'add', title: 'Build' });
  const b = cli.success({ action: 'add', title: 'Test' });
  const c = cli.success({ action: 'add', title: 'Ship' });
  const changes = { title: '  Ship candidate ', status: 'in_progress', priority: 'low', dependsOn: [b.id, a.id] };
  const revised = { ...c, ...changes, title: 'Ship candidate' };
  assert.deepEqual(cli.success({ action: 'update', id: c.id, changes }), revised);
  const high = { ...revised, priority: 'high' };
  assert.deepEqual(cli.success({ action: 'update', id: c.id, changes: { priority: 'high' } }), high);
  const bytes = readFileSync(cli.store);
  cli.failure({ action: 'delete', id: b.id }, 'REFERENCED');
  assert.deepEqual(readFileSync(cli.store), bytes);
  const cleared = { ...high, dependsOn: [] };
  assert.deepEqual(cli.success({ action: 'update', id: c.id, changes: { dependsOn: [] } }), cleared);
  assert.deepEqual(cli.success({ action: 'delete', id: b.id }), { deleted: b.id });
  assert.deepEqual(cli.success({ action: 'list' }), [{ ...a, blocked: false }, { ...cleared, blocked: false }]);
});

test('list uses case-insensitive substrings and intersects status and priority filters', t => {
  const cli = client(t);
  for (const fields of [
    { title: 'Parser release', priority: 'high' },
    { title: 'Draft parsER', status: 'in_progress' },
    { title: 'Run parser tests', status: 'done', priority: 'low' },
    { title: 'Ship docs', priority: 'high', status: 'done' }
  ]) cli.success({ action: 'add', ...fields });
  const bytes = readFileSync(cli.store);
  const ids = filters => cli.success({ action: 'list', ...filters }).map(row => row.id);
  assert.deepEqual(ids({ query: 'aRs' }), ['I0001', 'I0002', 'I0003']);
  assert.deepEqual(ids({ status: 'done' }), ['I0003', 'I0004']);
  assert.deepEqual(ids({ priority: 'high' }), ['I0001', 'I0004']);
  assert.deepEqual(ids({ status: 'open', priority: 'high', query: 'aRs' }), ['I0001']);
  assert.deepEqual(ids({ status: 'done', priority: 'high', query: 'aRs' }), []);
  assert.deepEqual(readFileSync(cli.store), bytes);
});

test('IDs expand past four digits and both list and ready sort by the numeric part', t => {
  const cli = client(t);
  mkdirSync(dirname(cli.store), { recursive: true });
  writeFileSync(cli.store, JSON.stringify({ version: 1, nextId: 9999, issues: [] }));
  assert.equal(cli.success({ action: 'add', title: 'A' }).id, 'I9999');
  assert.equal(cli.success({ action: 'add', title: 'B' }).id, 'I10000');
  const state = JSON.parse(readFileSync(cli.store));
  state.issues.reverse();
  writeFileSync(cli.store, JSON.stringify(state));
  for (const action of ['list', 'ready']) {
    assert.deepEqual(cli.success({ action }).map(issue => issue.id), ['I9999', 'I10000']);
  }
});

test('list checks every direct prerequisite using its current status', t => {
  const cli = client(t);
  const a = cli.success({ action: 'add', title: 'Build', status: 'in_progress' });
  const b = cli.success({ action: 'add', title: 'Test' });
  const c = cli.success({ action: 'add', title: 'Ship', dependsOn: [a.id, b.id] });
  const blocked = () => cli.success({ action: 'list', query: c.title })[0].blocked;
  assert.equal(blocked(), true);
  cli.success({ action: 'update', id: b.id, changes: { status: 'done' } });
  assert.equal(blocked(), true);
  cli.success({ action: 'update', id: a.id, changes: { status: 'done' } });
  assert.equal(blocked(), false);
});

test('title boundaries and rejected fields preserve issue data and the counter', t => {
  const cli = client(t);
  const first = cli.success({ action: 'add', title: ' A ' });
  assert.equal(first.title, 'A');
  const title = '🎨'.repeat(120);
  assert.equal(cli.success({ action: 'update', id: first.id, changes: { title: ' ' + title } }).title, title);
  const bytes = readFileSync(cli.store);
  for (const fields of [
    { title: ' \t ' }, { title: 'a'.repeat(121) }, { title: 1 }, { title: null },
    { status: 'closed' }, { status: null }, { priority: 'urgent' }, { priority: null },
    { dependsOn: null }, { dependsOn: first.id }, { dependsOn: [1] }, { dependsOn: ['I-1'] },
    { dependsOn: [first.id, first.id] }
  ]) {
    cli.failure({ action: 'add', title: 'Valid', ...fields }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(cli.store), bytes);
    cli.failure({ action: 'update', id: first.id, changes: fields }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
  assert.equal(cli.success({ action: 'add', title: 'Next allocation' }).id, 'I0002');
});

test('malformed requests, invalid filters and absent IDs yield the expected envelopes', t => {
  const cli = client(t);
  const { id } = cli.success({ action: 'add', title: 'Build' });
  const bytes = readFileSync(cli.store);
  for (const request of [
    '{', 'null', [], {}, { action: 'unknown' }, { action: 'add' },
    { action: 'list', query: 1 }, { action: 'list', query: null },
    { action: 'list', status: 'blocked' }, { action: 'list', priority: false },
    { action: 'update', id, changes: [] }, { action: 'update', id, changes: null },
    { action: 'delete', id: 1 }
  ]) {
    cli.failure(request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
  for (const request of [
    { action: 'delete', id: 'I9999' }, { action: 'update', id: 'I9999', changes: {} },
    { action: 'add', title: 'Build again', dependsOn: ['I9999'] },
    { action: 'update', id, changes: { dependsOn: ['I9999'] } }
  ]) {
    cli.failure(request, 'NOT_FOUND');
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
  for (const request of [
    { action: 'add', title: 'Self reference', dependsOn: ['I0002'] },
    { action: 'update', id, changes: { dependsOn: [id] } }
  ]) {
    cli.failure(request, 'DEPENDENCY_CYCLE');
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
});

test('every CRUD mutation replaces the open store with a complete JSON file', t => {
  const cli = client(t);
  const first = cli.success({ action: 'add', title: 'Build' });
  for (const [request, titles] of [
    [{ action: 'add', title: 'Test' }, ['Build', 'Test']],
    [{ action: 'update', id: first.id, changes: { title: 'Build v2' } }, ['Build v2', 'Test']],
    [{ action: 'delete', id: first.id }, ['Test']]
  ]) {
    const bytes = readFileSync(cli.store);
    const old = openSync(cli.store, 'r');
    try {
      cli.success(request);
      assert.deepEqual(readFileSync(old), bytes);
      const state = JSON.parse(readFileSync(cli.store));
      assert.equal(state.version, 1);
      assert.equal(state.nextId, 3);
      assert.deepEqual(state.issues.map(issue => issue.title), titles);
      for (const issue of state.issues) assert.equal(Object.hasOwn(issue, 'blocked'), false);
    } finally {
      closeSync(old);
    }
  }
});

test('corrupt JSON and malformed stored records survive reads and writes', t => {
  const cli = client(t);
  mkdirSync(dirname(cli.store), { recursive: true });
  for (const contents of ['{', '', 'null', '{"version":1,"nextId":1,"issues":[{}]}']) {
    writeFileSync(cli.store, contents);
    for (const request of [
      { action: 'list' }, { action: 'add', title: 'Build' },
      { action: 'update', id: 'I0001', changes: { title: 'Rebuild' } }, { action: 'delete', id: 'I0001' }
    ]) {
      cli.failure(request, 'CORRUPT_STORE');
      assert.equal(readFileSync(cli.store, 'utf8'), contents);
    }
  }
});

test('invalid UTF-8 inside a stored title is reported without replacing the bytes', t => {
  const cli = client(t);
  const issue = cli.success({ action: 'add', title: 'Release \uFFFD' });
  const bytes = readFileSync(cli.store);
  const marker = bytes.indexOf(Buffer.from('\uFFFD'));
  assert.ok(marker >= 0);
  bytes[marker] = 0xff;
  writeFileSync(cli.store, bytes);
  for (const request of [
    { action: 'ready' }, { action: 'export' }, { action: 'add', title: 'Package' },
    { action: 'import', data: { version: 1, nextId: 2, issues: [issue] } }
  ]) {
    cli.failure(request, 'CORRUPT_STORE');
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
});

test('a POSIX filename that resembles a SQLite URI is treated literally', { skip: process.platform === 'win32' }, t => {
  const directory = dirname(client(t).store);
  mkdirSync(directory, { recursive: true });
  const file = 'file:release?mode=ro';
  const program = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const invoke = request => JSON.parse(execFileSync(process.execPath, [
    program, '--store', file, '--request', JSON.stringify(request)
  ], { cwd: directory, encoding: 'utf8' }));
  const issue = { id: 'I0001', title: 'Build', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(invoke({ action: 'add', title: issue.title }), { ok: true, data: issue });
  assert.deepEqual(JSON.parse(readFileSync(join(directory, file))), { version: 1, nextId: 2, issues: [issue] });
  assert.deepEqual(invoke({ action: 'ready' }), { ok: true, data: [{ ...issue, blocked: false }] });
});

test('overlapping CLI writers keep every successful allocation and update', async t => {
  const cli = client(t);
  const program = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const exec = promisify(execFile);
  async function submit(request) {
    const { stdout } = await exec(process.execPath,
      [program, '--store', cli.store, '--request', JSON.stringify(request)], { timeout: 10000 });
    const result = JSON.parse(stdout);
    assert.deepEqual(result, { ok: true, data: result.data });
    return result.data;
  }
  const tasks = Array.from({ length: 12 }, (_, i) => ({ action: 'add', title: 'Task ' + i }));
  const added = await Promise.all(tasks.map(submit));
  const listed = cli.success({ action: 'list' });
  const expectedIds = tasks.map((_, i) => 'I' + String(i + 1).padStart(4, '0'));
  assert.deepEqual(listed.map(row => row.id), expectedIds);
  assert.deepEqual(listed, added.sort((a, b) => a.id.localeCompare(b.id)).map(issue => ({ ...issue, blocked: false })));
  await Promise.all([
    submit({ action: 'update', id: 'I0001', changes: { priority: 'high' } }),
    submit({ action: 'update', id: 'I0001', changes: { status: 'in_progress' } })
  ]);
  assert.deepEqual(cli.success({ action: 'list', priority: 'high' }),
    [{ ...listed[0], priority: 'high', status: 'in_progress' }]);
});
