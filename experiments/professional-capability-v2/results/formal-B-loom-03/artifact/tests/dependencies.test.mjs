import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectUnchangedError, freshStore, success } from './helpers.mjs';

test('blocked follows dependency status through completion and reopening', t => {
  const store = freshStore(t);
  const add = fields => success(store, { action: 'add', ...fields });
  const update = (id, changes) => ({ action: 'update', id, changes });
  const first = add({ title: 'Parser', status: 'done' });
  const second = add({ title: 'Scanner', status: 'in_progress' });
  const release = {
    id: 'I0003', title: 'Release', priority: 'high', status: 'open', dependsOn: [first.id, second.id],
  };
  assert.deepEqual(add({ title: 'Release', priority: 'high', dependsOn: [first.id, second.id] }), release);
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...first, blocked: false }, { ...second, blocked: false }, { ...release, blocked: true },
  ]);
  expectUnchangedError(store, update(release.id, { status: 'done' }), 'BLOCKED');
  const done = success(store, update(second.id, { status: 'done' }));
  assert.deepEqual(done, { ...second, status: 'done' });
  const filtered = () => success(store, { action: 'list', priority: 'high' });
  assert.deepEqual(filtered(), [{ ...release, blocked: false }]);
  assert.deepEqual(success(store, update(release.id, { status: 'done' })), { ...release, status: 'done' });

  const unfinished = add({ title: 'Manual check' });
  expectUnchangedError(store, update(release.id, { dependsOn: [unfinished.id] }), 'BLOCKED');
  expectUnchangedError(store, { action: 'add', title: 'Ship', status: 'done', dependsOn: [unfinished.id] }, 'BLOCKED');
  for (const status of ['open', 'in_progress']) {
    expectUnchangedError(store, update(second.id, { status }), 'BLOCKED');
  }
  assert.deepEqual(success(store, update(release.id, { status: 'open' })), release);
  assert.deepEqual(success(store, update(second.id, { status: 'in_progress' })), second);
  assert.deepEqual(filtered(), [{ ...release, blocked: true }]);
});

test('self-loops, longer cycles and missing references preserve the graph and next ID', t => {
  const store = freshStore(t);
  const a = success(store, { action: 'add', title: 'A' });
  const b = success(store, { action: 'add', title: 'B' });
  const c = success(store, { action: 'add', title: 'C' });
  const depends = (id, target) => ({ action: 'update', id, changes: { dependsOn: [target] } });
  success(store, depends(a.id, b.id));
  success(store, depends(b.id, c.id));
  const before = success(store, { action: 'export' });
  expectUnchangedError(store, depends(c.id, a.id), 'DEPENDENCY_CYCLE');
  expectUnchangedError(store, depends(c.id, c.id), 'DEPENDENCY_CYCLE');
  expectUnchangedError(store, { action: 'add', title: 'D', dependsOn: ['I0004'] }, 'DEPENDENCY_CYCLE');
  expectUnchangedError(store, { action: 'add', title: 'D', dependsOn: ['I9999'] }, 'NOT_FOUND');
  expectUnchangedError(store, depends(c.id, 'I9999'), 'NOT_FOUND');
  assert.deepEqual(success(store, { action: 'export' }), before);
  assert.equal(success(store, { action: 'add', title: 'D' }).id, 'I0004');
});

test('references protect a dependency until the last reference is removed', t => {
  const store = freshStore(t);
  const a = success(store, { action: 'add', title: 'A' });
  const b = success(store, { action: 'add', title: 'B', dependsOn: [a.id] });
  const c = success(store, { action: 'add', title: 'C', dependsOn: [a.id] });
  const remove = id => ({ action: 'delete', id });
  expectUnchangedError(store, remove(a.id), 'REFERENCED');
  assert.deepEqual(success(store, remove(b.id)), { deleted: b.id });
  assert.deepEqual(success(store, { action: 'list' }), [{ ...a, blocked: false }, { ...c, blocked: true }]);
  expectUnchangedError(store, remove(a.id), 'REFERENCED');
  success(store, { action: 'update', id: c.id, changes: { dependsOn: [] } });
  assert.deepEqual(success(store, remove(a.id)), { deleted: a.id });
});
