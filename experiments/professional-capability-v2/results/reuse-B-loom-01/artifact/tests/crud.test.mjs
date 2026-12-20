import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { failure, newStore, success } from './cli-helper.mjs';

test('CRUD persists core fields, applies defaults and never recycles deleted IDs', t => {
  const store = newStore(t);
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.equal(existsSync(dirname(store)), false);

  const first = { id: 'I0001', title: 'A', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(success(store, { action: 'add', title: ' A ' }), first);
  const changes = { title: 'R'.repeat(120), status: 'done', priority: 'low', dependsOn: [] };
  const updated = { ...first, ...changes };
  assert.deepEqual(success(store, { action: 'update', id: first.id, changes }), updated);
  assert.deepEqual(success(store, { action: 'update', id: first.id, changes: { title: ' Release ' } }), {
    ...updated, title: 'Release',
  });
  assert.equal(success(store, { action: 'add', title: 'Second' }).id, 'I0002');
  assert.deepEqual(success(store, { action: 'delete', id: 'I0002' }), { deleted: 'I0002' });
  assert.equal(success(store, { action: 'add', title: 'Third' }).id, 'I0003');
  for (const id of ['I0001', 'I0003']) success(store, { action: 'delete', id });
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.equal(success(store, { action: 'add', title: 'Fourth' }).id, 'I0004');
});

test('filters work individually and together across processes', t => {
  const store = newStore(t);
  const rows = [
    { title: 'Release parser', status: 'in_progress', priority: 'high' },
    { title: 'Parser notes', status: 'open', priority: 'high' },
    { title: 'Prepare PARSER', status: 'in_progress', priority: 'normal' },
    { title: 'Upload', status: 'done', priority: 'low' },
  ].map(fields => ({ ...success(store, { action: 'add', ...fields }), blocked: false }));
  const list = filters => success(store, { action: 'list', ...filters });
  const before = readFileSync(store);
  assert.deepEqual(list({}), rows);
  assert.deepEqual(list({ query: 'aRsE' }), rows.slice(0, 3));
  assert.deepEqual(list({ status: 'in_progress' }), [rows[0], rows[2]]);
  assert.deepEqual(list({ priority: 'high' }), rows.slice(0, 2));
  assert.deepEqual(list({ query: 'PaRs', status: 'in_progress', priority: 'high' }), [rows[0]]);
  assert.deepEqual(list({ query: 'missing' }), []);
  assert.deepEqual(readFileSync(store), before);
});

test('invalid requests preserve every byte and do not consume an ID', t => {
  const store = newStore(t);
  const { id } = success(store, { action: 'add', title: 'Original' });
  const before = readFileSync(store);
  const invalid = [
    '{', 'null', [], {}, { action: 'other' },
    { action: 'add' }, { action: 'update', id }, { action: 'update', id, changes: [] },
    { action: 'delete' }, { action: 'delete', id: 1 },
    { action: 'list', status: null }, { action: 'list', priority: 'urgent' },
    { action: 'list', query: 4 },
  ];
  for (const fields of [
    { title: '' }, { title: '  ' }, { title: 1 }, { title: 'X'.repeat(121), priority: 'high' },
    { status: 'started' }, { status: null }, { priority: 'urgent' }, { priority: 1 },
    { dependsOn: null }, { dependsOn: [1] }, { dependsOn: ['bad'] }, { dependsOn: [id, id] },
  ]) {
    invalid.push({ action: 'add', title: 'Candidate', extra: true, ...fields });
    invalid.push({ action: 'update', id, changes: { extra: true, ...fields } });
  }
  for (const request of invalid) {
    failure(store, request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  for (const request of [
    { action: 'update', id: 'I0999', changes: { priority: 'low' } },
    { action: 'delete', id: 'I0999' },
    { action: 'add', title: 'Candidate', dependsOn: ['I0999'] },
  ]) {
    failure(store, request, 'NOT_FOUND');
    assert.deepEqual(readFileSync(store), before);
  }
  assert.equal(success(store, { action: 'add', title: 'Valid' }).id, 'I0002');
});

test('each mutation atomically replaces the previous JSON file', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Initial' });
  for (const request of [
    { action: 'add', title: 'Second' },
    { action: 'update', id: first.id, changes: { priority: 'high' } },
    { action: 'delete', id: first.id },
    { action: 'import', data: { version: 1, nextId: 21, issues: [first] } },
  ]) {
    const handle = openSync(store, 'r');
    try {
      const before = readFileSync(store);
      success(store, request);
      assert.deepEqual(readFileSync(handle), before);
      const after = readFileSync(store);
      assert.notDeepEqual(after, before);
      assert.equal(JSON.parse(after).version, 1);
    } finally {
      closeSync(handle);
    }
  }
});

test('malformed stores survive reads and mutations', t => {
  const store = newStore(t);
  mkdirSync(dirname(store), { recursive: true });
  for (const content of ['{', 'null', '{"version":1,"issues":[],"nextId":0}']) {
    writeFileSync(store, content);
    for (const request of [
      { action: 'list' }, { action: 'ready' }, { action: 'export' },
      { action: 'import', data: { version: 1, nextId: 1, issues: [] } },
      { action: 'add', title: 'Candidate' },
      { action: 'update', id: 'I0001', changes: { title: 'Candidate' } },
      { action: 'delete', id: 'I0001' },
    ]) {
      failure(store, request, 'CORRUPT_STORE');
      assert.equal(readFileSync(store, 'utf8'), content);
    }
  }
});

test('invalid UTF-8 inside a JSON string cannot be read or overwritten', t => {
  const store = newStore(t);
  const issue = success(store, { action: 'add', title: 'Review \uFFFD' });
  const data = { version: 1, nextId: 2, issues: [issue] };
  assert.deepEqual(success(store, { action: 'export' }), data);

  const damaged = Buffer.from(JSON.stringify(data));
  const marker = damaged.indexOf('\uFFFD');
  assert.ok(marker >= 0);
  damaged[marker] = 0xff;
  writeFileSync(store, damaged);
  for (const request of [{ action: 'ready' }, { action: 'add', title: 'Next' }, { action: 'import', data }]) {
    failure(store, request, 'CORRUPT_STORE');
    assert.deepEqual(readFileSync(store), damaged);
  }
});

test('a reference protects its target until the dependent is deleted', t => {
  const store = newStore(t);
  const a = success(store, { action: 'add', title: 'Build' });
  const b = success(store, { action: 'add', title: 'Package', dependsOn: [a.id] });
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...a, blocked: false }, { ...b, blocked: true },
  ]);
  const before = readFileSync(store);
  failure(store, { action: 'delete', id: a.id }, 'REFERENCED');
  assert.deepEqual(readFileSync(store), before);
  assert.deepEqual(success(store, { action: 'delete', id: b.id }), { deleted: b.id });
  assert.deepEqual(success(store, { action: 'list' }), [{ ...a, blocked: false }]);
  assert.deepEqual(success(store, { action: 'delete', id: a.id }), { deleted: a.id });
  failure(store, { action: 'delete', id: a.id }, 'NOT_FOUND');
});

test('list uses numeric order when a stored ID has more than four digits', t => {
  const store = newStore(t);
  const a = success(store, { action: 'add', title: 'Build' });
  const issues = [{ ...a, id: 'I10000' }, { ...a, id: 'I9999' }, a];
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10001, issues }));
  assert.deepEqual(success(store, { action: 'list' }).map(issue => issue.id), ['I0001', 'I9999', 'I10000']);
  assert.equal(success(store, { action: 'add', title: 'Package' }).id, 'I10001');
});

test('overlapping CLI writers allocate distinct IDs and preserve every issue', async t => {
  const store = newStore(t);
  const run = promisify(execFile);
  const titles = Array.from({ length: 12 }, (_, i) => `Task ${i}`);
  const issues = await Promise.all(titles.map(async title => {
    const { stdout } = await run(process.execPath, [
      'src/cli.mjs', '--store', store, '--request', JSON.stringify({ action: 'add', title }),
    ], { timeout: 15000 });
    const reply = JSON.parse(stdout);
    assert.equal(reply.ok, true);
    return reply.data;
  }));
  const rows = success(store, { action: 'list' });
  assert.deepEqual(rows.map(row => row.id), titles.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  assert.deepEqual(rows.map(row => row.title).sort(), [...titles].sort());
  assert.deepEqual(rows, issues.sort((a, b) => a.id.localeCompare(b.id)).map(row => ({ ...row, blocked: false })));
});
