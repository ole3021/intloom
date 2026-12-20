import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { expectError, expectSuccess, freshStore, invoke, issue } from './cli-helpers.mjs';

test('a missing store stays absent on list, then add, update and delete survive restarts', t => {
  const store = freshStore(t);
  expectSuccess(store, { action: 'list' }, []);
  assert.equal(existsSync(dirname(store)), false);
  const draft = issue('I0001', 'Draft');
  expectSuccess(store, { action: 'add', title: '  Draft  ' }, draft);
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: 2, issues: [draft] });
  expectSuccess(store, { action: 'list' }, [{ ...draft, blocked: false }]);

  const changes = { title: '  Review  ', status: 'in_progress', priority: 'high', dependsOn: [] };
  const edited = { ...draft, ...changes, title: 'Review' };
  expectSuccess(store, { action: 'update', id: draft.id, changes }, edited);
  const lowered = { ...edited, priority: 'low' };
  expectSuccess(store, { action: 'update', id: draft.id, changes: { priority: 'low' } }, lowered);
  expectSuccess(store, { action: 'list' }, [{ ...lowered, blocked: false }]);
  expectSuccess(store, { action: 'delete', id: draft.id }, { deleted: draft.id });
  expectSuccess(store, { action: 'list' }, []);
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: 2, issues: [] });
});

test('IDs increase after deleting the highest ID and after emptying the tracker', t => {
  const store = freshStore(t);
  const ids = Array.from({ length: 12 }, (_, index) => 'I' + String(index + 1).padStart(4, '0'));
  for (const id of ids.slice(0, 10)) {
    expectSuccess(store, { action: 'add', title: 'Draft' }, issue(id, 'Draft'));
  }
  expectSuccess(store, { action: 'delete', id: 'I0010' }, { deleted: 'I0010' });
  expectSuccess(store, { action: 'add', title: 'Draft' }, issue('I0011', 'Draft'));
  for (const id of [...ids.slice(0, 9), 'I0011']) {
    expectSuccess(store, { action: 'delete', id }, { deleted: id });
  }
  expectSuccess(store, { action: 'list' }, []);
  expectSuccess(store, { action: 'add', title: 'Draft' }, issue('I0012', 'Draft'));
});

test('title bounds apply after trimming on add and update', t => {
  const store = freshStore(t);
  const max = '😀'.repeat(120);
  const first = issue('I0001', 'A');
  const second = issue('I0002', max);
  expectSuccess(store, { action: 'add', title: ' A ' }, first);
  expectSuccess(store, { action: 'add', title: ' ' + max + '\t' }, second);
  for (const title of [max, 'Z']) {
    expectSuccess(store, { action: 'update', id: first.id, changes: { title: ' ' + title + ' ' } },
      { ...first, title });
  }
  const before = readFileSync(store);
  for (const title of ['', ' \n ', 42, null, 'x'.repeat(121)]) {
    expectError(store, { action: 'add', title }, 'INVALID_INPUT');
    expectError(store, { action: 'update', id: first.id, changes: { title } }, 'INVALID_INPUT');
  }
  expectError(store, { action: 'add' }, 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), before);
});

test('every status and priority works on add and update and invalid values are rejected', t => {
  const store = freshStore(t);
  const values = [
    { status: 'open', priority: 'normal' },
    { status: 'in_progress', priority: 'low' },
    { status: 'done', priority: 'high' },
  ];
  for (const [i, fields] of values.entries()) {
    const added = issue('I000' + (i + 1), 'Draft', fields);
    expectSuccess(store, { action: 'add', title: added.title, ...fields }, added);
    const changes = values[(i + 1) % values.length];
    expectSuccess(store, { action: 'update', id: added.id, changes }, { ...added, ...changes });
    expectSuccess(store, { action: 'list', ...changes }, [{ ...added, ...changes, blocked: false }]);
  }
  const before = readFileSync(store);
  for (const changes of [{ status: 'closed' }, { status: null }, { priority: 'urgent' }, { priority: null }]) {
    expectError(store, { action: 'add', title: 'Reject', ...changes }, 'INVALID_INPUT');
    expectError(store, { action: 'update', id: 'I0001', changes }, 'INVALID_INPUT');
  }
  assert.deepEqual(readFileSync(store), before);
});

test('invalid requests preserve stored bytes and leave the next ID available', t => {
  const store = freshStore(t);
  expectSuccess(store, { action: 'add', title: 'Keep', extra: 'ok' }, issue('I0001', 'Keep'));
  const before = readFileSync(store);
  const invalid = [
    '{"action":', null, [], {}, { action: 'unknown' }, { action: 'add', title: 1 },
    { action: 'list', query: 3 }, { action: 'update', id: 'I0001', changes: [] },
    { action: 'update', id: 'I0001', changes: null }, { action: 'update', id: 'I0001', changes: { id: 'I0008' } },
    { action: 'delete', id: 1 }, { action: 'delete', id: 'I001' },
  ];
  for (const dependsOn of [null, 'I0001', [1], ['invalid'], ['I0001', 'I0001']]) {
    invalid.push({ action: 'add', title: 'Reject', dependsOn });
    invalid.push({ action: 'update', id: 'I0001', changes: { dependsOn } });
  }
  for (const request of invalid) {
    expectError(store, request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  expectSuccess(store, { action: 'add', title: 'Next' }, issue('I0002', 'Next'));
});

test('absent and deleted mutation targets return NOT_FOUND', t => {
  const store = freshStore(t);
  for (const id of ['I0099', 'I0001']) {
    if (id === 'I0001') {
      expectSuccess(store, { action: 'add', title: 'Discard' }, issue(id, 'Discard'));
      expectSuccess(store, { action: 'delete', id }, { deleted: id });
    }
    expectError(store, { action: 'update', id, changes: { priority: 'low' } }, 'NOT_FOUND');
    expectError(store, { action: 'delete', id }, 'NOT_FOUND');
  }
  expectSuccess(store, { action: 'list' }, []);
});

test('list combines status, priority and case-insensitive title filters', t => {
  const store = freshStore(t);
  const issues = [
    issue('I0001', 'Write Parser', { priority: 'high' }),
    issue('I0002', 'Parser tests', { status: 'done', priority: 'high' }),
    issue('I0003', 'parser docs', { priority: 'low' }),
    issue('I0004', 'Ship', { priority: 'high' }),
  ];
  for (const { title, priority, status } of issues) invoke(store, { action: 'add', title, priority, status }, 0);
  for (const [filters, indices] of [
    [{}, [0, 1, 2, 3]], [{ status: 'open' }, [0, 2, 3]], [{ priority: 'high' }, [0, 1, 3]],
    [{ query: 'aRs' }, [0, 1, 2]], [{ status: 'open', priority: 'high', query: 'aRs' }, [0]],
    [{ query: 'absent' }, []],
  ]) {
    expectSuccess(store, { action: 'list', ...filters }, indices.map(i => ({ ...issues[i], blocked: false })));
  }
  for (const filters of [{ status: 'todo' }, { priority: 'urgent' }, { query: 7 }, { query: null }]) {
    expectError(store, { action: 'list', ...filters }, 'INVALID_INPUT');
  }
});

test('list orders stored IDs numerically across four and five digits', t => {
  const store = freshStore(t);
  invoke(store, { action: 'add', title: 'Seed' }, 0);
  const issues = ['I10000', 'I0010', 'I0001', 'I9999'].map(id => issue(id, 'Draft'));
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10001, issues }));
  expectSuccess(store, { action: 'list' }, [2, 1, 3, 0].map(i => ({ ...issues[i], blocked: false })));
});
