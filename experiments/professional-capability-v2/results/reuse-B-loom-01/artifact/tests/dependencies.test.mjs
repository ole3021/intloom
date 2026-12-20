import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { failure, newStore, success } from './cli-helper.mjs';

test('rewiring dependencies accepts a DAG and rejects cycles without consuming IDs', t => {
  const store = newStore(t);
  const add = fields => success(store, { action: 'add', ...fields });
  const a = add({ title: 'Build' });
  const b = add({ title: 'Sign', dependsOn: [a.id] });
  const c = add({ title: 'Deliver', dependsOn: [b.id] });
  const before = readFileSync(store);
  for (const [request, code] of [
    [{ action: 'add', title: 'Self', dependsOn: ['I0004'] }, 'DEPENDENCY_CYCLE'],
    [{ action: 'update', id: a.id, changes: { dependsOn: [a.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'update', id: a.id, changes: { dependsOn: [c.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'update', id: b.id, changes: { dependsOn: ['I0090'] } }, 'NOT_FOUND'],
  ]) {
    failure(store, request, code);
    assert.deepEqual(readFileSync(store), before);
  }
  const d = add({ title: 'Audit', status: 'done' });
  assert.equal(d.id, 'I0004');
  const changes = { title: 'Deliver signed build', status: 'in_progress', priority: 'high',
    dependsOn: [a.id, b.id, d.id] };
  const updated = success(store, { action: 'update', id: c.id, changes });
  assert.deepEqual(updated, { ...c, ...changes });
  assert.deepEqual(success(store, { action: 'list', priority: 'high' }), [{ ...updated, blocked: true }]);
  success(store, { action: 'update', id: c.id, changes: { dependsOn: [] } });
  assert.deepEqual(success(store, { action: 'export' }).issues.find(row => row.id === c.id),
    { ...updated, dependsOn: [] });
});

test('completion and reopening respect all dependencies in the proposed state', t => {
  const store = newStore(t);
  const add = fields => success(store, { action: 'add', ...fields });
  const change = (id, changes) => ({ action: 'update', id, changes });
  const a = add({ title: 'Build', status: 'in_progress' });
  const b = add({ title: 'Review', status: 'done' });
  const c = add({ title: 'Ship', dependsOn: [a.id, b.id] });
  const done = { status: 'done' };
  function expectBlocked(request) {
    const before = readFileSync(store);
    failure(store, request, 'BLOCKED');
    assert.deepEqual(readFileSync(store), before);
  }
  expectBlocked({ action: 'add', title: 'Ship early', dependsOn: [b.id, a.id], ...done });
  expectBlocked(change(c.id, done));
  expectBlocked(change(b.id, { dependsOn: [a.id] }));
  assert.deepEqual(success(store, { action: 'list', query: 'Ship' }), [{ ...c, blocked: true }]);
  success(store, change(a.id, done));
  assert.deepEqual(success(store, { action: 'list', query: 'Ship' }), [{ ...c, blocked: false }]);
  success(store, change(c.id, done));
  expectBlocked(change(a.id, { status: 'open' }));
  expectBlocked(change(a.id, { status: 'in_progress' }));
  expectBlocked(change(b.id, { status: 'open' }));
  success(store, change(c.id, { dependsOn: [b.id] }));
  success(store, change(a.id, { status: 'open' }));
  success(store, change(c.id, { status: 'open', dependsOn: [a.id] }));
  assert.deepEqual(success(store, change(c.id, { ...done, dependsOn: [b.id] })),
    { ...c, ...done, dependsOn: [b.id] });
});
