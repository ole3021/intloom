import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { expectError, expectSuccess, freshStore, invoke, issue } from './cli-helpers.mjs';

test('import replaces the store, resolves forward references and restores the requested counter', t => {
  const store = freshStore(t);
  invoke(store, { action: 'add', title: 'Discard me' }, 0);
  const a = issue('I0002', 'Implement', { status: 'done' });
  const b = issue('I0010', 'Ship', { dependsOn: [a.id] });
  const data = { version: 1, nextId: 20, issues: [b, a] };
  expectSuccess(store, { action: 'import', data }, { imported: 2 });
  expectSuccess(store, { action: 'export' }, data);
  expectSuccess(store, { action: 'list' }, [{ ...a, blocked: false }, { ...b, blocked: false }]);
  expectSuccess(store, { action: 'add', title: 'Next' }, issue('I0020', 'Next'));

  const empty = { version: 1, nextId: 12, issues: [] };
  expectSuccess(store, { action: 'import', data: empty }, { imported: 0 });
  expectSuccess(store, { action: 'export' }, empty);
  expectSuccess(store, { action: 'add', title: 'Next' }, issue('I0012', 'Next'));
});

test('list sorts an unordered import numerically and derives blocked from its full graph', t => {
  const store = freshStore(t);
  const a = issue('I0001', 'A');
  const b = issue('I0002', 'B', { dependsOn: [a.id] });
  const c = issue('I0010', 'C', { dependsOn: [b.id, a.id] });
  expectSuccess(store, { action: 'import', data: { version: 1, nextId: 11, issues: [c, b, a] } }, { imported: 3 });
  expectSuccess(store, { action: 'list' }, [{ ...a, blocked: false }, { ...b, blocked: true }, { ...c, blocked: true }]);
});

test('export and import round-trip the core issues and the ID reserved after a deletion', t => {
  const source = freshStore(t);
  const copy = freshStore(t);
  const a = invoke(source, { action: 'add', title: 'A', status: 'done' }, 0).data;
  const b = invoke(source, { action: 'add', title: 'B', dependsOn: [a.id] }, 0).data;
  const c = invoke(source, { action: 'add', title: 'C' }, 0).data;
  expectSuccess(source, { action: 'delete', id: c.id }, { deleted: c.id });
  const { data } = invoke(source, { action: 'export' }, 0);
  assert.deepEqual(data, { version: 1, nextId: 4, issues: [a, b] });
  expectSuccess(copy, { action: 'import', data }, { imported: 2 });
  expectSuccess(copy, { action: 'export' }, data);
  for (const store of [source, copy]) {
    expectSuccess(store, { action: 'add', title: 'D' }, issue('I0004', 'D'));
  }
});

test('import validates every field and the future counter before replacing any bytes', t => {
  const store = freshStore(t);
  invoke(store, { action: 'add', title: 'Keep' }, 0);
  const before = readFileSync(store);
  const a = issue('I0003', 'A');
  const b = issue('I0004', 'B', { dependsOn: [a.id] });
  const data = { version: 1, nextId: 5, issues: [a, b] };
  function reject(snapshot) {
    expectError(store, { action: 'import', data: snapshot }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  for (const invalid of [undefined, null, [], 1, {}, { ...data, issues: {} }]) reject(invalid);
  for (const key of Object.keys(data)) {
    const partial = { ...data };
    delete partial[key];
    reject(partial);
  }
  for (const version of [2, '1']) reject({ ...data, version });
  for (const nextId of [0, -1, 3, 4, 4.5, '5', 2 ** 53]) reject({ ...data, nextId });
  for (const key of Object.keys(b)) {
    const partial = { ...b };
    delete partial[key];
    reject({ ...data, issues: [a, partial] });
  }
  for (const invalid of [
    null, [], 'issue', a, { ...b, id: 'I001' }, { ...b, id: 'I0000' },
    { ...b, id: 'I00004' }, { ...b, title: '' }, { ...b, title: ' B ' }, { ...b, title: 'x'.repeat(121) },
    { ...b, status: 'ready' }, { ...b, priority: null }, { ...b, dependsOn: a.id },
    { ...b, dependsOn: [42] }, { ...b, dependsOn: [a.id, a.id] },
  ]) reject({ ...data, issues: [a, invalid] });
});

test('invalid imported graphs preserve the destination and report the specific broken invariant', t => {
  const store = freshStore(t);
  invoke(store, { action: 'add', title: 'Keep' }, 0);
  const before = readFileSync(store);
  const first = issue('I0001', 'Unrelated');
  const a = issue('I0002', 'A');
  const b = issue('I0003', 'B', { dependsOn: [a.id], status: 'done' });
  const c = issue('I0004', 'C', { dependsOn: [b.id] });
  const snapshot = tail => ({ version: 1, nextId: 5, issues: [first, ...tail] });
  for (const [tail, code] of [
    [[{ ...a, dependsOn: ['I0042'] }], 'NOT_FOUND'],
    [[{ ...a, dependsOn: [a.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...a, dependsOn: [c.id] }, { ...b, status: 'open' }, c], 'DEPENDENCY_CYCLE'],
    [[b, a], 'BLOCKED'],
    [[b, { ...a, status: 'in_progress' }], 'BLOCKED'],
  ]) {
    expectError(store, { action: 'import', data: snapshot(tail) }, code);
    assert.deepEqual(readFileSync(store), before);
  }
  const valid = snapshot([b, { ...a, status: 'done' }]);
  expectSuccess(store, { action: 'import', data: valid }, { imported: 3 });
  expectSuccess(store, { action: 'export' }, valid);
});
