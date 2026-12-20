import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { failure, fixture, success } from './helpers.mjs';

test('list and export describe an absent store under a missing parent', (t) => {
  const store = fixture(t, 'nested', 'deeper');
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 1, issues: [] });
});

test('malformed request JSON and unknown actions have the public error envelope', (t) => {
  const store = fixture(t);
  failure(store, '{"action":', 'INVALID_INPUT');
  failure(store, { action: 'rename' }, 'INVALID_INPUT');
});

test('CRUD persists between processes and deletion preserves the next ID', (t) => {
  const store = fixture(t, 'nested', 'deeper');
  const first = {
    id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [],
  };
  assert.deepEqual(success(store, { action: 'add', title: '  Write parser  ' }), first);
  assert.deepEqual(success(store, { action: 'list' }), [{ ...first, blocked: false }]);

  const changes = { title: 'Review parser', priority: 'high' };
  const updated = { ...first, ...changes };
  assert.deepEqual(success(store, { action: 'update', id: first.id, changes }), updated);
  assert.deepEqual(success(store, { action: 'list' }), [{ ...updated, blocked: false }]);
  assert.deepEqual(success(store, { action: 'delete', id: first.id }), { deleted: first.id });
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.equal(success(store, { action: 'add', title: 'Next task' }).id, 'I0002');
});

test('export preserves the updated issue fields and the future counter', (t) => {
  const store = fixture(t);
  const first = success(store, { action: 'add', title: 'Write parser' });
  const changes = { title: 'Review parser', priority: 'high' };
  success(store, { action: 'update', id: first.id, changes });
  assert.deepEqual(success(store, { action: 'export' }), {
    version: 1, nextId: 2, issues: [{ ...first, ...changes }],
  });
});

test('an unfinished prerequisite blocks completion and a done dependent blocks reopening', (t) => {
  const store = fixture(t);
  const a = success(store, { action: 'add', title: 'Design' });
  const b = success(store, { action: 'add', title: 'Build', dependsOn: [a.id] });
  const updateStatus = (id, status) => ({ action: 'update', id, changes: { status } });

  assert.deepEqual(success(store, { action: 'list' }), [
    { ...a, blocked: false }, { ...b, blocked: true },
  ]);
  failure(store, updateStatus(b.id, 'done'), 'BLOCKED');
  failure(store, { action: 'delete', id: a.id }, 'REFERENCED');
  success(store, updateStatus(a.id, 'done'));
  success(store, updateStatus(b.id, 'done'));
  failure(store, updateStatus(a.id, 'in_progress'), 'BLOCKED');
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...a, status: 'done', blocked: false }, { ...b, status: 'done', blocked: false },
  ]);
});

test('import replaces existing issues and retains its counter across restart', (t) => {
  const store = fixture(t);
  success(store, { action: 'add', title: 'Superseded' });
  const a = { id: 'I0003', title: 'A', status: 'done', priority: 'normal', dependsOn: [] };
  const b = { ...a, id: 'I0006', title: 'B', status: 'in_progress' };
  const c = { id: 'I0007', title: 'C', status: 'open', priority: 'high', dependsOn: [a.id, b.id] };
  const data = { version: 1, nextId: 12, issues: [c, a, b] };
  assert.deepEqual(success(store, { action: 'import', data }), { imported: 3 });
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...a, blocked: false }, { ...b, blocked: false }, { ...c, blocked: true },
  ]);
  success(store, { action: 'update', id: b.id, changes: { status: 'done' } });
  assert.deepEqual(success(store, { action: 'list', priority: 'high' }), [{ ...c, blocked: false }]);
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I0012');
});

test('a cycle in an import leaves existing JSON and its counter intact', (t) => {
  const store = fixture(t);
  const original = success(store, { action: 'add', title: 'Keep me' });
  const before = readFileSync(store);
  JSON.parse(before.toString('utf8'));
  const a = { ...original, id: 'I0004', dependsOn: ['I0005'] };
  const b = { ...original, id: 'I0005', dependsOn: ['I0004'] };
  failure(store, {
    action: 'import', data: { version: 1, nextId: 6, issues: [a, b] },
  }, 'DEPENDENCY_CYCLE');
  assert.deepEqual(readFileSync(store), before);
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 2, issues: [original] });
});

test('a mutation reports corrupt store JSON and preserves the original bytes', (t) => {
  const store = fixture(t);
  const broken = Buffer.from('{"issues": [');
  writeFileSync(store, broken);
  failure(store, { action: 'add', title: 'Attempt' }, 'CORRUPT_STORE');
  assert.deepEqual(readFileSync(store), broken);
});
