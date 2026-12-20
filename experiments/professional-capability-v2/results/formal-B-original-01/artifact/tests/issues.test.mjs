import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { expectError, expectSuccess, issue, newStore } from './helpers.mjs';

test('rejects malformed request objects and unknown actions', t => {
  const store = newStore(t);
  for (const raw of ['null', '[]', '{}', '123', '{"action":null}', '{"action":"constructor"}']) {
    expectError(store, raw, 'INVALID_INPUT');
  }
});

test('CRUD preserves fields across restarts and never reuses a deleted ID', t => {
  const store = newStore(t);
  const a = issue('I0001', 'A');
  const b = issue('I0002', 'B', { priority: 'high', status: 'in_progress' });
  expectSuccess(store, { action: 'add', title: ' A ' }, a);
  expectSuccess(store, { action: 'add', title: 'B', priority: 'high', status: 'in_progress' }, b);
  expectSuccess(store, { action: 'update', id: a.id, changes: { priority: 'low' } }, { ...a, priority: 'low' });
  const changed = { ...a, title: 'New title', status: 'done', priority: 'low' };
  expectSuccess(store, { action: 'update', id: a.id, changes: { status: 'done', title: ' New title  ', dependsOn: [] } }, changed);
  expectSuccess(store, { action: 'list' }, [changed, b].map(row => ({ ...row, blocked: false })));
  expectSuccess(store, { action: 'delete', id: b.id }, { deleted: b.id });
  expectError(store, { action: 'delete', id: b.id }, 'NOT_FOUND');
  expectSuccess(store, { action: 'add', title: 'C' }, issue('I0003', 'C'));
  for (const id of ['I0001', 'I0003']) expectSuccess(store, { action: 'delete', id }, { deleted: id });
  expectSuccess(store, { action: 'list' }, []);
  expectSuccess(store, { action: 'add', title: 'D' }, issue('I0004', 'D'));
});

test('rejects invalid known fields and preserves the original file and counter', t => {
  const store = newStore(t);
  const a = issue('I0001', 'X');
  expectSuccess(store, { action: 'add', title: ' X ' }, a);
  const previous = readFileSync(store);
  const invalidFields = [
    { title: '' }, { title: ' \t ' }, { title: 7 }, { title: 'a'.repeat(121) },
    { status: null }, { status: 'closed' }, { priority: 'urgent', futureField: true },
    { priority: null }, { dependsOn: null }, { dependsOn: 'I0001' }, { dependsOn: [3] },
    { dependsOn: ['I0001', 'I0001'] }
  ];
  const invalidRequests = [
    { action: 'add' },
    ...invalidFields.flatMap(fields => [
      { action: 'add', title: 'Candidate', ...fields },
      { action: 'update', id: a.id, changes: { title: 'Replace', ...fields } }
    ]),
    ...[null, 'invalid', [], 0].map(changes => ({ action: 'update', id: a.id, changes })),
    { action: 'update', id: a.id },
    { action: 'update', id: a.id, changes: { id: 'I0002' } },
    { action: 'update', id: 1, changes: {} }, { action: 'delete', id: 'I1' }, { action: 'delete' }
  ];
  for (const request of invalidRequests) {
    expectError(store, request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), previous);
  }
  for (const action of ['update', 'delete']) {
    expectError(store, { action, id: 'I0002', changes: { priority: 'high' } }, 'NOT_FOUND');
    assert.deepEqual(readFileSync(store), previous);
  }
  const title = '😃'.repeat(120);
  expectSuccess(store, { action: 'add', title: ' ' + title + ' ' }, issue('I0002', title));
  expectSuccess(store, { action: 'update', id: a.id, changes: { title } }, { ...a, title });
  expectSuccess(store, { action: 'list' }, [a.id, 'I0002'].map(id => ({ ...issue(id, title), blocked: false })));
});

test('filters are independently optional, conjunctive and case-insensitive for title queries', t => {
  const store = newStore(t);
  const rows = [
    issue('I0001', 'Write PARser', { priority: 'high' }),
    issue('I0002', 'Use parser', { priority: 'high', status: 'done' }),
    issue('I0003', 'Test Parser', { priority: 'low' }),
    issue('I0004', 'Write docs', { priority: 'high' })
  ];
  for (const { id, ...fields } of rows) expectSuccess(store, { action: 'add', ...fields }, { id, ...fields });
  const status = 'open', priority = 'high', query = 'aRs';
  const cases = [
    [{}, [0, 1, 2, 3]], [{ status }, [0, 2, 3]], [{ priority }, [0, 1, 3]], [{ query }, [0, 1, 2]],
    [{ status, priority }, [0, 3]], [{ status, query }, [0, 2]], [{ priority, query }, [0, 1]],
    [{ status, priority, query }, [0]], [{ query: 'no match' }, []]
  ];
  for (const [filters, indexes] of cases) {
    expectSuccess(store, { action: 'list', ...filters }, indexes.map(i => ({ ...rows[i], blocked: false })));
  }
  for (const filters of [{ status: 'any' }, { priority: 'medium' }, { query: 2 }, { query: null }]) {
    expectError(store, { action: 'list', ...filters }, 'INVALID_INPUT');
  }
});

test('query matches Greek sigma in either lowercase form and treats punctuation literally', t => {
  const store = newStore(t);
  const row = issue('I0001', 'ΟΣ [v1.0]');
  expectSuccess(store, { action: 'add', title: row.title }, row);
  for (const query of ['σ', 'ς', 'οσ [V1.0]']) {
    expectSuccess(store, { action: 'list', query }, [{ ...row, blocked: false }]);
  }
  for (const query of ['[v1x0]', '.*', 'A'.repeat(121)]) {
    expectSuccess(store, { action: 'list', query }, []);
  }
});
