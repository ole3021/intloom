import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { failure, fixture, success } from './helpers.mjs';

test('missing store reads and malformed requests leave the store absent', t => {
  const file = fixture(t, 'one', 'two');
  assert.deepEqual(success(file, { action: 'list' }), []);
  for (const request of ['{', [], 'null', {}, { action: [] }, { action: 'missing' }]) {
    failure(file, request, 'INVALID_INPUT');
  }
  assert.equal(existsSync(dirname(file)), false);
});

test('each CRUD mutation replaces a complete JSON snapshot', t => {
  const file = fixture(t, 'one', 'two');
  const a = { id: 'I0001', title: 'A', status: 'open', priority: 'normal', dependsOn: [] };
  const b = { id: 'I0002', title: 'B', status: 'in_progress', priority: 'high', dependsOn: [] };
  assert.deepEqual(success(file, { action: 'add', title: '  A  ' }), a);
  let expected = { version: 1, nextId: 2, issues: [a] };
  assert.deepEqual(JSON.parse(readFileSync(file)), expected);

  function replace(request, reply, next) {
    const before = readFileSync(file);
    const fd = openSync(file, 'r');
    try {
      assert.deepEqual(success(file, request), reply);
      assert.deepEqual(readFileSync(fd), before, 'old handle still reads the original bytes');
    } finally {
      closeSync(fd);
    }
    assert.deepEqual(JSON.parse(readFileSync(file)), next);
    assert.deepEqual(success(file, { action: 'list' }), next.issues.map(issue => ({ ...issue, blocked: false })));
    expected = next;
  }

  replace({ action: 'add', title: ' B ', status: 'in_progress', priority: 'high', dependsOn: [] },
    b, { version: 1, nextId: 3, issues: [a, b] });
  const lowered = { ...b, priority: 'low' };
  replace({ action: 'update', id: b.id, changes: { priority: 'low' } },
    lowered, { ...expected, issues: [a, lowered] });
  const done = { ...a, title: 'Completed', status: 'done', priority: 'high' };
  replace({ action: 'update', id: a.id, changes: { title: ' Completed ', status: 'done', priority: 'high', dependsOn: [] } },
    done, { ...expected, issues: [done, lowered] });
  replace({ action: 'delete', id: b.id }, { deleted: b.id }, { ...expected, issues: [done] });
  replace({ action: 'delete', id: a.id }, { deleted: a.id }, { ...expected, issues: [] });
});

test('ID allocation survives deleting the newest issue and emptying the store', t => {
  const file = fixture(t);
  function add(expected) {
    assert.equal(success(file, { action: 'add', title: 'Task' }).id, expected);
  }
  function remove(id) {
    assert.deepEqual(success(file, { action: 'delete', id }), { deleted: id });
  }
  add('I0001');
  add('I0002');
  remove('I0002');
  add('I0003');
  remove('I0001');
  remove('I0003');
  assert.deepEqual(success(file, { action: 'list' }), []);
  for (const id of ['I0004', 'I0005', 'I0006', 'I0007', 'I0008', 'I0009', 'I0010']) add(id);
});

test('add and update accept the title boundaries and each status and priority', t => {
  const file = fixture(t);
  const cases = [
    { title: 'A', status: 'done', priority: 'low' },
    { title: '界'.repeat(120), status: 'in_progress', priority: 'high' },
    { title: '🚲'.repeat(120), status: 'open', priority: 'normal' },
  ];
  for (const fields of cases) {
    const input = { ...fields, title: '  ' + fields.title + '\t', extra: null };
    const added = success(file, { action: 'add', ...input });
    assert.deepEqual(added, { id: added.id, ...fields, dependsOn: [] });
    assert.deepEqual(success(file, { action: 'update', id: 'I0001', changes: input }),
      { id: 'I0001', ...fields, dependsOn: [] });
  }
});

test('invalid CRUD preserves the exact store and its next ID', t => {
  const file = fixture(t);
  const { id } = success(file, { action: 'add', title: 'Retain' });
  const before = readFileSync(file);
  function reject(request, code = 'INVALID_INPUT') {
    failure(file, request, code);
    assert.deepEqual(readFileSync(file), before);
  }

  reject('[');
  reject({ action: 'add' });
  for (const changes of [
    { title: 17 }, { title: null }, { title: '   ' }, { title: 'x'.repeat(121) },
    { status: 'closed' }, { status: null }, { status: true },
    { priority: 'urgent' }, { priority: null }, { priority: 1 },
    { dependsOn: id }, { dependsOn: null }, { dependsOn: [1] },
    { dependsOn: ['I1'] }, { dependsOn: [id, id] },
  ]) {
    const mixed = { title: 'Attempted edit', extra: true, ...changes };
    reject({ action: 'add', ...mixed });
    reject({ action: 'update', id, changes: mixed });
  }
  for (const changes of [null, [], 'bad', 42, undefined]) reject({ action: 'update', id, changes });
  for (const action of ['update', 'delete']) {
    for (const target of [null, 1, 'I1', 'I0000', 'I00001', undefined]) {
      reject({ action, id: target, changes: {} });
    }
    reject({ action, id: 'I0123', changes: {} }, 'NOT_FOUND');
  }
  assert.equal(success(file, { action: 'add', title: 'Second' }).id, 'I0002');
});

test('status, priority and case-insensitive title filters are conjunctive and ordered', t => {
  const file = fixture(t);
  const rows = [
    ['The Parser', 'open', 'high'], ['parSER changes', 'done', 'high'],
    ['First parser', 'open', 'low'], ['Lexer', 'open', 'high'], ['new parseR', 'open', 'high'],
  ].map(([title, status, priority]) => success(file, { action: 'add', title, status, priority }));
  function matches(filters, indices) {
    assert.deepEqual(success(file, { action: 'list', ...filters }),
      indices.map(i => ({ ...rows[i], blocked: false })));
  }
  matches({}, [0, 1, 2, 3, 4]);
  matches({ status: 'open' }, [0, 2, 3, 4]);
  matches({ priority: 'high' }, [0, 1, 3, 4]);
  matches({ query: 'aRs' }, [0, 1, 2, 4]);
  matches({ query: 'aRs', status: 'open', priority: 'high' }, [0, 4]);
  matches({ query: 'absent' }, []);
  for (const filters of [
    { query: 0 }, { query: null }, { status: 'closed' }, { status: null },
    { priority: 'urgent' }, { priority: null },
  ]) failure(file, { action: 'list', ...filters }, 'INVALID_INPUT');
});

test('case-insensitive search matches Greek sigma forms and treats query text literally', t => {
  const file = fixture(t);
  const match = success(file, { action: 'add', title: 'ΟΣ [QA]' });
  success(file, { action: 'add', title: 'ΟΣ Q' });
  for (const query of ['Σ [qa]', 'ς [Qa]', 'σ [QA]']) {
    assert.deepEqual(success(file, { action: 'list', query }), [{ ...match, blocked: false }]);
  }
  for (const query of ['.*', '.'.repeat(121)]) {
    assert.deepEqual(success(file, { action: 'list', query }), []);
  }
});

test('corrupt store content survives every CRUD action', t => {
  const file = fixture(t);
  for (const content of ['{"issues":[', 'null', '{"version":1,"nextId":0,"issues":[]}']) {
    writeFileSync(file, content);
    for (const request of [
      { action: 'list' }, { action: 'add', title: 'Add' },
      { action: 'update', id: 'I0001', changes: {} }, { action: 'delete', id: 'I0001' },
    ]) {
      failure(file, request, 'CORRUPT_STORE');
      assert.deepEqual(readFileSync(file), Buffer.from(content));
    }
  }
});

test('a writer exiting during its mutation releases the lock and preserves the prior state', t => {
  const file = fixture(t);
  success(file, { action: 'add', title: 'Retain' });
  const before = readFileSync(file);
  const storeModule = new URL('../src/store.mjs', import.meta.url);
  const script = `
    import { changeStore } from ${JSON.stringify(storeModule.href)};
    changeStore(process.argv[1], state => {
      state.issues.length = 0;
      process.exit(27);
    });
  `;
  const stopped = spawnSync(process.execPath, ['--input-type=module', '-e', script, file], { timeout: 5000 });
  assert.equal(stopped.status, 27, stopped.stderr?.toString());
  assert.deepEqual(readFileSync(file), before);
  assert.equal(success(file, { action: 'add', title: 'After interruption' }).id, 'I0002');
  assert.deepEqual(success(file, { action: 'list' }).map(issue => issue.title), ['Retain', 'After interruption']);
});

test('list orders by numeric ID across the four-digit boundary', t => {
  const file = fixture(t);
  const issue = { title: 'Issue', status: 'open', priority: 'normal', dependsOn: [] };
  const issues = ['I10000', 'I0003', 'I9999'].map(id => ({ id, ...issue }));
  writeFileSync(file, JSON.stringify({ version: 1, issues, nextId: 10001 }));
  assert.deepEqual(success(file, { action: 'list' }).map(row => row.id), ['I0003', 'I9999', 'I10000']);
  assert.equal(success(file, { action: 'add', title: 'Next' }).id, 'I10001');
});

test('simultaneous writers all retain their issues and receive distinct IDs', async t => {
  const file = fixture(t, 'one', 'two');
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const run = promisify(execFile);
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) =>
    run(process.execPath, [cli, '--store', file, '--request', JSON.stringify({ action: 'add', title: String(i) })],
      { timeout: 15_000 })));
  const rows = results.map((result, i) => {
    if (result.status === 'rejected') throw result.reason;
    const reply = JSON.parse(result.value.stdout);
    assert.equal(reply.ok, true);
    assert.equal(reply.data.title, String(i));
    return { ...reply.data, blocked: false };
  });
  rows.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(success(file, { action: 'list' }), rows);
  assert.deepEqual(rows.map(row => row.id), Array.from({ length: 12 }, (_, i) => 'I' + String(i + 1).padStart(4, '0')));
});
