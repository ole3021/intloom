import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { assertRejectedWithoutChange, fixture, invoke } from './cli-helpers.mjs';

test('branching dependencies are valid, while missing references and cycles roll back', t => {
  const store = join(fixture(t), 'issues.json');
  const add = (title, dependsOn) => ({ action: 'add', title, dependsOn });
  const a = invoke(store, add('Design', []));
  const b = invoke(store, add('Build', [a.id]));
  const c = invoke(store, add('Document', [a.id]));
  const d = invoke(store, { ...add('Ship', [c.id, b.id]), status: 'in_progress', priority: 'high' });
  assert.deepEqual(d, {
    id: 'I0004', title: 'Ship', status: 'in_progress', priority: 'high', dependsOn: [c.id, b.id]
  });
  assert.deepEqual(invoke(store, { action: 'export' }).issues, [a, b, c, d]);
  const changePrerequisites = dependsOn => ({ action: 'update', id: a.id, changes: { dependsOn } });
  for (const [request, code] of [
    [add('Missing', ['I0099']), 'NOT_FOUND'],
    [changePrerequisites(['I0099']), 'NOT_FOUND'],
    [add('Self', ['I0005']), 'DEPENDENCY_CYCLE'],
    [changePrerequisites([a.id]), 'DEPENDENCY_CYCLE'],
    [changePrerequisites([d.id]), 'DEPENDENCY_CYCLE'],
    ['{"action":', 'INVALID_INPUT']
  ]) assertRejectedWithoutChange(store, request, code);
  assert.equal(invoke(store, add('Next', [])).id, 'I0005');
});

test('done checks apply to both ends of a dependency after all requested changes', t => {
  const store = join(fixture(t), 'issues.json');
  const a = invoke(store, { action: 'add', title: 'Draft' });
  const b = invoke(store, { action: 'add', title: 'Review', status: 'in_progress' });
  const c = invoke(store, { action: 'add', title: 'Publish', dependsOn: [a.id, b.id] });
  const done = invoke(store, { action: 'add', title: 'Released', status: 'done' });
  const edit = (id, changes) => ({ action: 'update', id, changes });
  const listed = () => invoke(store, { action: 'list', query: 'Publish' });
  assert.deepEqual(listed(), [{ ...c, blocked: true }]);
  for (const dependsOn of [[a.id], [b.id]]) {
    assertRejectedWithoutChange(store, { action: 'add', title: 'Premature', status: 'done', dependsOn }, 'BLOCKED');
    assertRejectedWithoutChange(store, edit(done.id, { dependsOn }), 'BLOCKED');
  }
  invoke(store, edit(a.id, { status: 'done' }));
  assertRejectedWithoutChange(store, edit(c.id, { status: 'done' }), 'BLOCKED');
  assert.deepEqual(listed(), [{ ...c, blocked: true }]);
  invoke(store, edit(b.id, { status: 'done' }));
  assert.deepEqual(listed(), [{ ...c, blocked: false }]);
  invoke(store, edit(c.id, { status: 'done' }));
  for (const status of ['open', 'in_progress']) {
    assertRejectedWithoutChange(store, edit(a.id, { status }), 'BLOCKED');
  }
  assert.deepEqual(invoke(store, edit(c.id, { dependsOn: [b.id] })), { ...c, status: 'done', dependsOn: [b.id] });
  invoke(store, edit(a.id, { status: 'open' }));
  invoke(store, edit(c.id, { status: 'in_progress', dependsOn: [a.id, b.id] }));
  invoke(store, edit(b.id, { status: 'open' }));
  assert.deepEqual(listed(), [{ ...c, status: 'in_progress', blocked: true }]);
});

test('deletion succeeds only after the last incoming reference is removed', t => {
  const store = join(fixture(t), 'issues.json');
  const a = invoke(store, { action: 'add', title: 'Prerequisite' });
  const b = invoke(store, { action: 'add', title: 'First dependent', dependsOn: [a.id] });
  const c = invoke(store, { action: 'add', title: 'Second dependent', dependsOn: [a.id] });
  const remove = id => ({ action: 'delete', id });
  assertRejectedWithoutChange(store, remove(a.id), 'REFERENCED');
  assert.deepEqual(invoke(store, { action: 'update', id: b.id, changes: { dependsOn: [] } }), { ...b, dependsOn: [] });
  assert.deepEqual(invoke(store, { action: 'list', query: b.title }), [{ ...b, dependsOn: [], blocked: false }]);
  assertRejectedWithoutChange(store, remove(a.id), 'REFERENCED');
  invoke(store, remove(b.id));
  assert.deepEqual(invoke(store, remove(c.id)), { deleted: c.id });
  assert.deepEqual(invoke(store, { action: 'list' }), [{ ...a, blocked: false }]);
  assert.deepEqual(invoke(store, { action: 'export' }), { version: 1, nextId: 4, issues: [a] });
  assert.deepEqual(invoke(store, remove(a.id)), { deleted: a.id });
  assert.deepEqual(invoke(store, { action: 'export' }), { version: 1, nextId: 4, issues: [] });
});
