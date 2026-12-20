import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { expectError, expectSuccess, invoke, issue, newStore } from './helpers.mjs';

const empty = { version: 1, nextId: 1, issues: [] };
const source = issue('I0010', 'Source', { status: 'done' });
const target = issue('I0020', 'Target', { dependsOn: [source.id] });

test('imports forward references as a replacement and resumes allocation at the supplied counter', t => {
  const store = newStore(t);
  expectSuccess(store, { action: 'export' }, empty);
  assert.equal(existsSync(store), false);
  expectSuccess(store, { action: 'add', title: 'Old' }, issue('I0001', 'Old'));
  const snapshot = { version: 1, nextId: 45, issues: [target, source] };
  expectSuccess(store, { action: 'import', data: snapshot }, { imported: 2 });
  expectSuccess(store, { action: 'list' }, [source, target].map(row => ({ ...row, blocked: false })));
  const last = issue('I0045', 'Last');
  expectSuccess(store, { action: 'add', title: last.title }, last);
  expectSuccess(store, { action: 'delete', id: last.id }, { deleted: last.id });
  const result = invoke(store, { action: 'export' });
  assert.equal(result.status, 0);
  result.body.data.issues.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(result.body, { ok: true, data: { version: 1, nextId: 46, issues: [source, target] } });

  const other = newStore(t);
  expectSuccess(other, { action: 'import', data: result.body.data }, { imported: 2 });
  expectSuccess(other, { action: 'add', title: 'After restore' }, issue('I0046', 'After restore'));
  const cleared = { ...empty, nextId: 9 };
  expectSuccess(store, { action: 'import', data: cleared }, { imported: 0 });
  expectSuccess(store, { action: 'list' }, []);
  expectSuccess(store, { action: 'export' }, cleared);
  expectSuccess(store, { action: 'add', title: 'New' }, issue('I0009', 'New'));
});

test('invalid snapshot shapes, counters and late issue fields leave original store bytes intact', t => {
  const store = newStore(t);
  expectSuccess(store, { action: 'add', title: 'Keep' }, issue('I0001', 'Keep'));
  const before = readFileSync(store);
  const snapshot = { version: 1, nextId: 30, issues: [source, target] };
  function reject(data) {
    expectError(store, { action: 'import', data }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  for (const data of [undefined, null, [], 2, {}]) reject(data);
  for (const key of Object.keys(snapshot)) {
    const partial = { ...snapshot };
    delete partial[key];
    reject(partial);
  }
  for (const version of [2, '1']) reject({ ...snapshot, version });
  reject({ ...snapshot, issues: {} });
  for (const nextId of [null, 0, -1, '30', 30.5, 12, 20, 2 ** 53]) reject({ ...snapshot, nextId });
  const rejectRow = row => reject({ ...snapshot, issues: [source, row] });
  for (const row of [null, [], 'broken']) rejectRow(row);
  for (const key of Object.keys(target)) {
    const partial = { ...target };
    delete partial[key];
    rejectRow(partial);
  }
  for (const fields of [
    { id: source.id }, { id: '1' }, { id: 'I1' }, { id: 'X0001' }, { id: 'I0000' }, { id: 'I00020' },
    { title: ' ' }, { title: 'T'.repeat(121) }, { status: 'started' }, { priority: 'medium' },
    { dependsOn: null }, { dependsOn: [7] }, { dependsOn: ['I1'] }, { dependsOn: [source.id, source.id] }
  ]) rejectRow({ ...target, ...fields });
  expectSuccess(store, { action: 'add', title: 'Next' }, issue('I0002', 'Next'));
});

test('imports resolve dependencies within the incoming graph and preserve the prior snapshot on failure', t => {
  const store = newStore(t);
  const keep = issue('I0001', 'Keep');
  const before = { version: 1, nextId: 50, issues: [keep] };
  expectSuccess(store, { action: 'import', data: before }, { imported: 1 });
  const middle = issue('I0015', 'Middle', { dependsOn: [target.id] });
  for (const [issues, code] of [
    [[{ ...target, dependsOn: ['I0999'] }], 'NOT_FOUND'],
    [[{ ...target, dependsOn: [keep.id] }], 'NOT_FOUND'],
    [[{ ...target, dependsOn: [target.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...source, status: 'open', dependsOn: [middle.id] }, middle, target], 'DEPENDENCY_CYCLE'],
    [[{ ...target, status: 'done' }, { ...source, status: 'in_progress' }], 'BLOCKED']
  ]) {
    expectError(store, { action: 'import', data: { version: 1, nextId: 22, issues } }, code);
    expectSuccess(store, { action: 'export' }, before);
  }
  expectSuccess(store, { action: 'add', title: 'Next' }, issue('I0050', 'Next'));
});
