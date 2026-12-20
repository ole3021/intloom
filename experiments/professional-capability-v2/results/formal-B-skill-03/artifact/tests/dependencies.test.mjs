import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { expectError, expectSuccess, makeFixture } from './helpers.mjs';

const a = { id: 'I0001', title: 'A', status: 'open', priority: 'normal', dependsOn: [] };
const b = { ...a, id: 'I0002', title: 'B' };
const c = { ...a, id: 'I0003', title: 'C' };

function add(store, { id, ...fields }) {
  expectSuccess(store, { action: 'add', ...fields }, { id, ...fields });
}

test('dependency edits preserve other fields and reject invalid or absent references', t => {
  const store = join(makeFixture(t), 'store.json');
  add(store, a);
  add(store, b);
  const both = { ...c, dependsOn: [b.id, a.id] };
  add(store, both);
  const renamed = { ...both, title: 'Renamed' };
  expectSuccess(store, { action: 'update', id: c.id, changes: { title: 'Renamed' } }, renamed);
  const changes = { dependsOn: [a.id, b.id], status: 'in_progress', priority: 'high' };
  const edited = { ...renamed, ...changes };
  expectSuccess(store, { action: 'update', id: c.id, changes }, edited);
  const snapshot = { version: 1, nextId: 4, issues: [a, b, edited] };
  expectSuccess(store, { action: 'export' }, snapshot);
  const before = readFileSync(store);
  for (const [dependsOn, code] of [
    [a.id, 'INVALID_INPUT'], [[1], 'INVALID_INPUT'], [['I1'], 'INVALID_INPUT'],
    [[a.id, a.id], 'INVALID_INPUT'], [[a.id, 'I0042'], 'NOT_FOUND'],
  ]) {
    expectError(store, { action: 'add', title: 'New', dependsOn }, code);
    expectError(store, { action: 'update', id: c.id, changes: { title: 'Attempt', dependsOn } }, code);
    assert.deepEqual(readFileSync(store), before);
  }
  expectSuccess(store, { action: 'update', id: c.id, changes: { dependsOn: [] } },
    { ...edited, dependsOn: [] });
});

test('self-edges and indirect cycles fail without changing edges or consuming IDs', t => {
  const store = join(makeFixture(t), 'store.json');
  expectError(store, { action: 'add', title: 'Self', dependsOn: [a.id] }, 'DEPENDENCY_CYCLE');
  add(store, a);
  add(store, { ...b, dependsOn: [a.id] });
  add(store, { ...c, dependsOn: [b.id] });
  const before = readFileSync(store);
  for (const dependsOn of [[a.id], [c.id]]) {
    expectError(store, { action: 'update', id: a.id, changes: { dependsOn } }, 'DEPENDENCY_CYCLE');
    assert.deepEqual(readFileSync(store), before);
  }
  expectError(store, { action: 'delete', id: a.id }, 'REFERENCED');
  assert.deepEqual(readFileSync(store), before);
  expectSuccess(store, { action: 'update', id: b.id, changes: { dependsOn: [] } }, b);
  expectSuccess(store, { action: 'delete', id: a.id }, { deleted: a.id });
  expectSuccess(store, { action: 'list' }, [
    { ...b, blocked: false }, { ...c, dependsOn: [b.id], blocked: true },
  ]);
});

test('completion and reopening enforce the done invariant in both directions', t => {
  const store = join(makeFixture(t), 'store.json');
  const doneA = { ...a, status: 'done' };
  const work = { ...c, priority: 'high', dependsOn: [a.id, b.id] };
  add(store, doneA);
  add(store, b);
  add(store, work);
  const listed = blocked => expectSuccess(store, { action: 'list', priority: 'high' }, [{ ...work, blocked }]);
  listed(true);
  const before = readFileSync(store);
  expectError(store, { action: 'add', title: 'Premature', status: 'done', dependsOn: [b.id] }, 'BLOCKED');
  expectError(store, { action: 'update', id: c.id, changes: { status: 'done' } }, 'BLOCKED');
  expectError(store, { action: 'update', id: a.id, changes: { dependsOn: [b.id] } }, 'BLOCKED');
  assert.deepEqual(readFileSync(store), before);
  const doneB = { ...b, status: 'done' };
  expectSuccess(store, { action: 'update', id: b.id, changes: { status: 'done' } }, doneB);
  listed(false);
  expectSuccess(store, { action: 'update', id: c.id, changes: { status: 'done' } }, { ...work, status: 'done' });
  const completed = readFileSync(store);
  for (const status of ['open', 'in_progress']) {
    expectError(store, { action: 'update', id: a.id, changes: { status } }, 'BLOCKED');
    assert.deepEqual(readFileSync(store), completed);
  }
  expectSuccess(store, { action: 'update', id: c.id, changes: { status: 'open' } }, work);
  expectSuccess(store, { action: 'update', id: a.id, changes: { status: 'in_progress' } },
    { ...a, status: 'in_progress' });
  listed(true);
  expectSuccess(store, { action: 'export' },
    { version: 1, nextId: 4, issues: [{ ...a, status: 'in_progress' }, doneB, work] });
});

test('deep chains with a shared prerequisite validate without exhausting the call stack', t => {
  const store = join(makeFixture(t), 'store.json');
  const size = 12000;
  const id = n => 'I' + String(n).padStart(4, '0');
  const issues = Array.from({ length: size }, (_, index) => {
    const number = index + 1;
    const dependsOn = number === size ? [] : [id(number + 1)];
    if (number < size - 1) dependsOn.push(id(size));
    return { ...a, id: id(number), title: `Issue #${number}`, dependsOn };
  });
  // A prepared JSON store exercises long paths beyond a single CLI request's argument limit.
  writeFileSync(store, JSON.stringify({ version: 1, nextId: size + 1, issues }));
  const last = issues.at(-1);
  expectSuccess(store, { action: 'list', query: last.title }, [{ ...last, blocked: false }]);
  const before = readFileSync(store);
  expectError(store, { action: 'update', id: last.id, changes: { dependsOn: [a.id] } }, 'DEPENDENCY_CYCLE');
  assert.deepEqual(readFileSync(store), before);
});
