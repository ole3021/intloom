import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { expectError, expectSuccess, freshStore, invoke, issue } from './cli-helpers.mjs';

test('self-edges and indirect cycles fail without consuming an ID or changing the graph', t => {
  const store = freshStore(t);
  expectError(store, { action: 'add', title: 'Self', dependsOn: ['I0001'] }, 'DEPENDENCY_CYCLE');
  const a = issue('I0001', 'A');
  const b = issue('I0002', 'B', { dependsOn: [a.id] });
  const c = issue('I0003', 'C', { dependsOn: [a.id, b.id] });
  for (const { id, ...fields } of [a, b, c]) {
    expectSuccess(store, { action: 'add', ...fields }, { id, ...fields });
  }
  const snapshot = { version: 1, nextId: 4, issues: [a, b, c] };
  expectSuccess(store, { action: 'export' }, snapshot);
  const before = readFileSync(store);
  for (const [request, code] of [
    [{ action: 'add', title: 'Missing', dependsOn: ['I0099'] }, 'NOT_FOUND'],
    [{ action: 'update', id: c.id, changes: { dependsOn: ['I0099'] } }, 'NOT_FOUND'],
    [{ action: 'update', id: a.id, changes: { dependsOn: [a.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'update', id: a.id, changes: { dependsOn: [c.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'delete', id: a.id }, 'REFERENCED'],
    [{ action: 'import', data: { ...snapshot, nextId: 2 } }, 'INVALID_INPUT'],
  ]) {
    expectError(store, request, code);
    assert.deepEqual(readFileSync(store), before);
    expectSuccess(store, { action: 'export' }, snapshot);
  }
  expectSuccess(store, { action: 'add', title: 'Next' }, issue('I0004', 'Next'));
});

test('edits change dependency links and deleting a prerequisite requires releasing every reference', t => {
  const store = freshStore(t);
  const a = invoke(store, { action: 'add', title: 'A' }, 0).data;
  const b = invoke(store, { action: 'add', title: 'B' }, 0).data;
  expectSuccess(store, { action: 'update', id: b.id, changes: { dependsOn: [a.id] } }, { ...b, dependsOn: [a.id] });
  const c = invoke(store, { action: 'add', title: 'C' }, 0).data;
  const changes = { title: 'Edited', status: 'in_progress', priority: 'high', dependsOn: [b.id, a.id] };
  const edit = { action: 'update', id: c.id };
  expectSuccess(store, { ...edit, changes }, { ...c, ...changes });
  const lowered = { ...c, ...changes, priority: 'low' };
  expectSuccess(store, { ...edit, changes: { priority: 'low' } }, lowered);
  expectSuccess(store, { action: 'list', priority: 'low' }, [{ ...lowered, blocked: true }]);
  expectError(store, { action: 'delete', id: a.id }, 'REFERENCED');
  const released = { ...lowered, dependsOn: [b.id] };
  expectSuccess(store, { ...edit, changes: { dependsOn: [b.id] } }, released);
  expectError(store, { action: 'delete', id: a.id }, 'REFERENCED');
  expectSuccess(store, { action: 'update', id: b.id, changes: { dependsOn: [] } }, b);
  expectSuccess(store, { action: 'delete', id: a.id }, { deleted: a.id });
  expectSuccess(store, { action: 'list' }, [{ ...b, blocked: false }, { ...released, blocked: true }]);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 4, issues: [b, released] });
});

test('blocked follows current prerequisite statuses, including prerequisites outside the list filters', t => {
  const store = freshStore(t);
  const a = invoke(store, { action: 'add', title: 'A', status: 'done' }, 0).data;
  const b = invoke(store, { action: 'add', title: 'B' }, 0).data;
  const dependsOn = [a.id, b.id];
  const c = invoke(store, { action: 'add', title: 'C', dependsOn }, 0).data;
  const finishC = { action: 'update', id: c.id, changes: { status: 'done' } };
  const setStatus = (id, status) => ({ action: 'update', id, changes: { status } });
  for (const status of ['open', 'in_progress']) {
    expectSuccess(store, setStatus(b.id, status), { ...b, status });
    expectSuccess(store, { action: 'list', query: 'C' }, [{ ...c, blocked: true }]);
    expectError(store, { action: 'add', title: 'D', status: 'done', dependsOn }, 'BLOCKED');
    expectError(store, finishC, 'BLOCKED');
    expectError(store, { action: 'update', id: a.id, changes: { dependsOn: [b.id] } }, 'BLOCKED');
  }
  expectSuccess(store, setStatus(b.id, 'done'), { ...b, status: 'done' });
  expectSuccess(store, { action: 'list', query: 'C' }, [{ ...c, blocked: false }]);
  expectSuccess(store, finishC, { ...c, status: 'done' });
  for (const status of ['open', 'in_progress']) {
    expectError(store, setStatus(a.id, status), 'BLOCKED');
  }
  const d = invoke(store, { action: 'add', title: 'D', status: 'done', dependsOn: [a.id] }, 0).data;
  expectSuccess(store, setStatus(c.id, 'open'), c);
  expectError(store, setStatus(a.id, 'open'), 'BLOCKED');
  expectSuccess(store, setStatus(d.id, 'open'), { ...d, status: 'open' });
  expectSuccess(store, setStatus(a.id, 'open'), { ...a, status: 'open' });
  expectSuccess(store, { action: 'list', query: 'C' }, [{ ...c, blocked: true }]);
  // Validate a multi-field change against its final links and status.
  const changes = { status: 'done', dependsOn: [b.id] };
  expectSuccess(store, { ...finishC, changes }, { ...c, ...changes });
});
