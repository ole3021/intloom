import test from 'node:test';
import { expectError, expectSuccess, issue, newStore } from './helpers.mjs';

function add(store, row) {
  const { id, ...fields } = row;
  expectSuccess(store, { action: 'add', ...fields }, row);
}

test('list computes blocked from all prerequisites and done issues protect each prerequisite', t => {
  const store = newStore(t);
  const a = issue('I0001', 'Build');
  const b = issue('I0002', 'Test', { status: 'in_progress' });
  const c = issue('I0003', 'Ship', { dependsOn: [b.id, a.id], priority: 'high' });
  for (const row of [a, b, c]) add(store, row);

  const setStatus = (row, status) => {
    expectSuccess(store, { action: 'update', id: row.id, changes: { status } }, { ...row, status });
    row.status = status;
  };
  const expectBlockedUpdate = (row, changes) => {
    expectError(store, { action: 'update', id: row.id, changes }, 'BLOCKED');
  };
  const checkList = blocked => {
    expectSuccess(store, { action: 'list', priority: 'high' }, [{ ...c, blocked }]);
  };

  checkList(true);
  expectError(store, { action: 'add', title: 'Early', status: 'done', dependsOn: [a.id] }, 'BLOCKED');
  setStatus(a, 'done');
  checkList(true);
  expectBlockedUpdate(c, { status: 'done' });
  setStatus(b, 'done');
  checkList(false);
  setStatus(c, 'done');

  const d = issue('I0004', 'Sign off', { status: 'done', dependsOn: [a.id] });
  add(store, d);
  expectBlockedUpdate(a, { status: 'open' });
  expectBlockedUpdate(a, { status: 'in_progress' });
  setStatus(c, 'open');
  expectBlockedUpdate(a, { status: 'open' });
  expectBlockedUpdate(d, { dependsOn: [c.id] });
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 5, issues: [a, b, c, d] });
  setStatus(d, 'open');
  setStatus(a, 'in_progress');
  checkList(true);
});

test('update replaces dependency lists, preserves omitted fields and releases removed references', t => {
  const store = newStore(t);
  const a = issue('I0001', 'A');
  const b = issue('I0002', 'B', { status: 'in_progress', priority: 'high', dependsOn: [a.id] });
  const c = issue('I0003', 'C');
  for (const row of [a, b, c]) add(store, row);
  const update = changes => ({ action: 'update', id: c.id, changes });
  const changes = { title: 'Revised', priority: 'low', status: 'in_progress', dependsOn: [b.id, a.id] };
  const revised = { ...c, ...changes };
  expectSuccess(store, update(changes), revised);
  revised.priority = 'high';
  expectSuccess(store, update({ priority: 'high' }), revised);
  expectError(store, update({ title: 'Rejected', dependsOn: [a.id, a.id] }), 'INVALID_INPUT');
  expectError(store, { action: 'delete', id: b.id }, 'REFERENCED');
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 4, issues: [a, b, revised] });
  revised.dependsOn = [];
  expectSuccess(store, update({ dependsOn: [] }), revised);
  expectSuccess(store, { action: 'delete', id: b.id }, { deleted: b.id });
  expectSuccess(store, { action: 'list' }, [a, revised].map(row => ({ ...row, blocked: false })));
  expectError(store, { action: 'delete', id: b.id }, 'NOT_FOUND');
});

test('cycles, absent dependencies and referenced deletes preserve the snapshot and next ID', t => {
  const store = newStore(t);
  const a = issue('I0001', 'A');
  const b = issue('I0002', 'B', { dependsOn: [a.id] });
  const c = issue('I0003', 'C', { dependsOn: [b.id] });
  for (const row of [a, b, c]) add(store, row);
  const snapshot = { version: 1, nextId: 4, issues: [a, b, c] };
  const update = id => ({ action: 'update', id: a.id, changes: { dependsOn: [id] } });
  for (const [request, code] of [
    [update(a.id), 'DEPENDENCY_CYCLE'],
    [update(c.id), 'DEPENDENCY_CYCLE'],
    [update('I0999'), 'NOT_FOUND'],
    [{ action: 'add', title: 'Self', dependsOn: ['I0004'] }, 'DEPENDENCY_CYCLE'],
    [{ action: 'add', title: 'Missing', dependsOn: ['I0999'] }, 'NOT_FOUND'],
    [{ action: 'delete', id: a.id }, 'REFERENCED']
  ]) {
    expectError(store, request, code);
    expectSuccess(store, { action: 'export' }, snapshot);
  }
  add(store, issue('I0004', 'D'));
});
