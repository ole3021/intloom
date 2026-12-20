import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { expectError, freshStore, success } from './helpers.mjs';

test('non-object requests, missing actions and unknown actions are invalid', t => {
  const store = freshStore(t);
  for (const request of [null, [], 12, {}, { action: 'unknown' }, { action: 'toString' }]) {
    expectError(store, request, 'INVALID_INPUT');
  }
});

test('updates preserve omitted fields and return only core fields', t => {
  const store = freshStore(t);
  const issue = success(store, { action: 'add', title: 'First', priority: 'high' });
  const other = success(store, { action: 'add', title: 'Other' });
  const renamed = { ...issue, title: 'Changed' };
  const changed = { ...renamed, status: 'in_progress', priority: 'low', dependsOn: [other.id] };
  assert.deepEqual(success(store, { action: 'update', id: issue.id, changes: { title: ' Changed ' } }), renamed);
  assert.deepEqual(success(store, {
    action: 'update', id: issue.id, changes: { status: 'in_progress', priority: 'low', dependsOn: [other.id] },
  }), changed);
  const cleared = { ...changed, dependsOn: [] };
  assert.deepEqual(success(store, { action: 'update', id: issue.id, changes: { dependsOn: [] } }), cleared);
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...cleared, blocked: false }, { ...other, blocked: false },
  ]);
});

test('deleting the highest or every issue never recycles an ID', t => {
  const store = freshStore(t);
  const add = () => success(store, { action: 'add', title: 'Task' }).id;
  const remove = id => assert.deepEqual(success(store, { action: 'delete', id }), { deleted: id });
  assert.deepEqual([add(), add(), add()], ['I0001', 'I0002', 'I0003']);
  remove('I0003');
  assert.equal(add(), 'I0004');
  for (const id of ['I0004', 'I0001', 'I0002']) remove(id);
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.equal(add(), 'I0005');
});

test('title bounds apply to trimmed Unicode characters on add and update', t => {
  const store = freshStore(t);
  for (const title of ['x', 'x'.repeat(120), '🚀'.repeat(120)]) {
    const issue = success(store, { action: 'add', title: '  ' + title + '  ' });
    assert.equal(issue.title, title);
    const changed = success(store, {
      action: 'update', id: 'I0001', changes: { title: '\t' + title + '\n' },
    });
    assert.equal(changed.title, title);
    assert.equal(success(store, { action: 'list' })[0].title, title);
  }
});

test('invalid fields and missing targets preserve the exact bytes and counter', t => {
  const store = freshStore(t);
  const { id } = success(store, { action: 'add', title: 'Original' });
  const before = readFileSync(store);
  function reject(request, code = 'INVALID_INPUT') {
    expectError(store, request, code);
    assert.deepEqual(readFileSync(store), before);
  }
  reject({ action: 'add' });
  for (const fields of [
    { title: null }, { title: 7 }, { title: '  ' }, { title: 'a'.repeat(121) },
    { status: 'new' }, { status: null }, { priority: 'urgent' }, { priority: null },
    { dependsOn: null }, { dependsOn: 'I0001' }, { dependsOn: [7] }, { dependsOn: ['I1'] },
    { dependsOn: [id, id] },
  ]) {
    reject({ action: 'add', title: 'Incoming', extra: true, ...fields });
    reject({ action: 'update', id, changes: { extra: true, ...fields } });
  }
  for (const changes of [null, [], 'done']) reject({ action: 'update', id, changes });
  for (const target of [null, 1, 'I1', 'I0000']) {
    reject({ action: 'update', id: target, changes: { title: 'Changed' } });
    reject({ action: 'delete', id: target });
  }
  reject({ action: 'update', id: 'I9000', changes: { title: 'Changed' } }, 'NOT_FOUND');
  reject({ action: 'delete', id: 'I9000' }, 'NOT_FOUND');
  assert.equal(success(store, { action: 'add', title: 'Second' }).id, 'I0002');
});

test('list intersects valid filters and maintains ascending ID order', t => {
  const store = freshStore(t);
  for (const [title, status, priority] of [
    ['Scan parser', 'open', 'high'], ['Ship PARSER tests', 'done', 'high'],
    ['Repair parser', 'open', 'normal'], ['Write docs', 'open', 'high'],
    ['Fix output', 'in_progress', 'low'],
  ]) {
    success(store, { action: 'add', title, status, priority });
  }
  const ids = filters => success(store, { action: 'list', ...filters }).map(issue => issue.id);
  assert.deepEqual(ids({}), ['I0001', 'I0002', 'I0003', 'I0004', 'I0005']);
  assert.deepEqual(ids({ status: 'open' }), ['I0001', 'I0003', 'I0004']);
  assert.deepEqual(ids({ priority: 'high' }), ['I0001', 'I0002', 'I0004']);
  assert.deepEqual(ids({ query: 'aRs' }), ['I0001', 'I0002', 'I0003']);
  assert.deepEqual(ids({ status: 'open', priority: 'high', query: 'aRs' }), ['I0001']);
  assert.deepEqual(ids({ status: 'done', priority: 'low' }), []);
  assert.deepEqual(ids({ query: '' }), ids({}));
  for (const filters of [{ status: 'x' }, { priority: 'x' }, { query: 9 }, { query: null }]) {
    expectError(store, { action: 'list', ...filters }, 'INVALID_INPUT');
  }
});

test('query matches literal substrings across Unicode letter cases', t => {
  const store = freshStore(t);
  const issue = success(store, { action: 'add', title: 'ΚΟΣ [v1.0]' });
  const find = query => success(store, { action: 'list', query });
  for (const query of ['οσ', 'Ος', '[V1.0]']) {
    assert.deepEqual(find(query), [{ ...issue, blocked: false }]);
  }
  for (const query of ['v1X0', '.*', 'v1[.]0', 'Σ'.repeat(121)]) {
    assert.deepEqual(find(query), []);
  }
});
