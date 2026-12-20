import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { expectError, expectSuccess, makeFixture } from './helpers.mjs';

const first = { id: 'I0001', title: 'Original', status: 'open', priority: 'normal', dependsOn: [] };
const second = { ...first, id: 'I0002', title: 'Second' };
const fourth = { ...first, id: 'I0004', title: 'Fourth', status: 'done' };
const sixth = { ...first, id: 'I0006', title: 'Sixth', status: 'in_progress', priority: 'low' };

test('a shuffled snapshot replaces old issues, resolves forward references and restores its counter', t => {
  const store = join(makeFixture(t), 'store.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const dependent = { ...second, dependsOn: [fourth.id, sixth.id] };
  const issues = [sixth, dependent, fourth];
  const data = { version: 1, nextId: 42, issues };
  const input = { ...data, issues: [sixth, { ...dependent, blocked: false }, fourth] };
  expectSuccess(store, { action: 'import', data: input }, { imported: 3 });
  expectSuccess(store, { action: 'export' }, data);
  expectSuccess(store, { action: 'list' }, [
    { ...dependent, blocked: true }, { ...fourth, blocked: false }, { ...sixth, blocked: false },
  ]);
  expectSuccess(store, { action: 'update', id: sixth.id, changes: { status: 'done' } }, { ...sixth, status: 'done' });
  expectSuccess(store, { action: 'list', query: 'Second' }, [{ ...dependent, blocked: false }]);
  expectSuccess(store, { action: 'add', title: 'Next' }, { ...first, id: 'I0042', title: 'Next' });
  const empty = { version: 1, nextId: 8, issues: [] };
  expectSuccess(store, { action: 'import', data: empty }, { imported: 0 });
  expectSuccess(store, { action: 'export' }, empty);
  expectSuccess(store, { action: 'add', title: 'Next' }, { ...first, id: 'I0008', title: 'Next' });
});

test('export after deletion round-trips with the next unused ID and only core fields', t => {
  const store = join(makeFixture(t), 'store.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  expectSuccess(store, { action: 'add', title: second.title }, second);
  expectSuccess(store, { action: 'delete', id: second.id }, { deleted: second.id });
  const snapshot = { version: 1, nextId: 3, issues: [first] };
  const exported = expectSuccess(store, { action: 'export' }, snapshot);
  const destination = join(makeFixture(t), 'missing parent', 'restored.json');
  expectSuccess(destination, { action: 'import', data: exported }, { imported: 1 });
  expectSuccess(destination, { action: 'export' }, snapshot);
  expectSuccess(destination, { action: 'add', title: 'Next' }, { ...first, id: 'I0003', title: 'Next' });
});

test('invalid snapshot shape, fields and graphs preserve every byte and the future ID', t => {
  const store = join(makeFixture(t), 'store.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const original = { version: 1, nextId: 2, issues: [first] };
  const before = readFileSync(store);
  const candidate = { version: 1, nextId: 7, issues: [second, fourth] };
  function reject(data, code = 'INVALID_INPUT') {
    expectError(store, { action: 'import', data }, code);
    assert.deepEqual(readFileSync(store), before);
    expectSuccess(store, { action: 'export' }, original);
  }
  for (const data of [undefined, null, [], 'snapshot', {}, { ...candidate, version: '1' },
    { ...candidate, version: 2 }, { ...candidate, issues: {} }]) reject(data);
  for (const key of Object.keys(candidate)) {
    const data = { ...candidate };
    delete data[key];
    reject(data);
  }
  for (const nextId of [0, 3, 4, 7.5, '7', 2 ** 53]) reject({ ...candidate, nextId });
  function rejectRow(row, code) {
    reject({ ...candidate, issues: [second, row] }, code);
  }
  for (const key of Object.keys(fourth)) {
    const row = { ...fourth };
    delete row[key];
    rejectRow(row);
  }
  for (const fields of [
    { id: second.id }, { id: 'I4' }, { title: '  ' }, { title: ' padded ' },
    { title: 5 }, { title: 'a'.repeat(121) },
    { status: null }, { priority: 'urgent' }, { dependsOn: second.id }, { dependsOn: [42] },
    { dependsOn: [second.id, second.id] },
  ]) rejectRow({ ...fourth, ...fields });
  rejectRow(null);
  rejectRow({ ...fourth, dependsOn: ['I0005'] }, 'NOT_FOUND');
  rejectRow({ ...fourth, dependsOn: [fourth.id] }, 'DEPENDENCY_CYCLE');
  reject({ ...candidate, issues: [
    { ...second, dependsOn: [sixth.id] }, { ...fourth, status: 'open', dependsOn: [second.id] },
    { ...sixth, dependsOn: [fourth.id] },
  ] }, 'DEPENDENCY_CYCLE');
  rejectRow({ ...fourth, dependsOn: [second.id] }, 'BLOCKED');
  expectSuccess(store, { action: 'add', title: second.title }, second);
});
