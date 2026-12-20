import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { failure, fixture, success } from './helpers.mjs';

test('dependency edits reject self-links, indirect cycles, missing IDs and referenced deletion', t => {
  const file = fixture(t);
  const a = success(file, { action: 'add', title: 'A' });
  const b = { id: 'I0002', title: 'B', status: 'in_progress', priority: 'high', dependsOn: [a.id] };
  assert.deepEqual(success(file, {
    action: 'add', title: b.title, status: b.status, priority: b.priority, dependsOn: b.dependsOn,
  }), b);
  const c = success(file, { action: 'add', title: 'C', dependsOn: [b.id] });
  const before = readFileSync(file);
  const snapshot = success(file, { action: 'export' });
  for (const [request, code] of [
    ['{', 'INVALID_INPUT'],
    [{ action: 'add', title: 'Self', dependsOn: ['I0004'] }, 'DEPENDENCY_CYCLE'],
    [{ action: 'update', id: b.id, changes: { dependsOn: [b.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'update', id: a.id, changes: { dependsOn: [c.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'add', title: 'Missing dependency', dependsOn: ['I0099'] }, 'NOT_FOUND'],
    [{ action: 'update', id: a.id, changes: { dependsOn: ['I0099'] } }, 'NOT_FOUND'],
    [{ action: 'delete', id: a.id }, 'REFERENCED'],
  ]) {
    failure(file, request, code);
    assert.deepEqual(readFileSync(file), before);
    assert.deepEqual(success(file, { action: 'export' }), snapshot);
  }
  assert.equal(success(file, { action: 'add', title: 'D' }).id, 'I0004');
  for (const id of ['I0004', c.id, b.id, a.id]) {
    assert.deepEqual(success(file, { action: 'delete', id }), { deleted: id });
  }
  assert.deepEqual(success(file, { action: 'list' }), []);
});

test('completion and reopening use the proposed status and dependencies together', t => {
  const file = fixture(t);
  const a = success(file, { action: 'add', title: 'A', status: 'done' });
  const b = success(file, { action: 'add', title: 'B' });
  const c = success(file, { action: 'add', title: 'C', dependsOn: [a.id, b.id] });
  assert.deepEqual(c.dependsOn, [a.id, b.id]);
  const edit = (id, changes) => ({ action: 'update', id, changes });

  failure(file, { action: 'add', title: 'D', status: 'done', dependsOn: [b.id] }, 'BLOCKED');
  failure(file, edit(c.id, { status: 'done' }), 'BLOCKED');
  failure(file, edit(a.id, { dependsOn: [b.id] }), 'BLOCKED');
  assert.deepEqual(success(file, edit(c.id, { priority: 'high' })), { ...c, priority: 'high' });
  const changes = { title: 'Released', status: 'done', priority: 'low', dependsOn: [a.id] };
  assert.deepEqual(success(file, edit(c.id, changes)), { ...c, ...changes });
  assert.deepEqual(success(file, { action: 'export' }).issues, [a, b, { ...c, ...changes }]);
  for (const status of ['open', 'in_progress']) {
    failure(file, edit(a.id, { status }), 'BLOCKED');
  }
  assert.deepEqual(success(file, { action: 'export' }).issues, [a, b, { ...c, ...changes }]);

  assert.equal(success(file, edit(c.id, { status: 'open', dependsOn: [a.id, b.id] })).status, 'open');
  assert.equal(success(file, edit(a.id, { status: 'in_progress' })).status, 'in_progress');
  success(file, edit(a.id, { status: 'done' }));
  success(file, edit(b.id, { status: 'done' }));
  const completed = success(file, edit(c.id, { status: 'done' }));
  assert.deepEqual(completed, { ...c, ...changes, dependsOn: [a.id, b.id] });
  assert.deepEqual(success(file, edit(c.id, { dependsOn: [] })), { ...completed, dependsOn: [] });
  assert.equal(success(file, edit(a.id, { status: 'open' })).status, 'open');
});

test('two branches can share a prerequisite and complete independently', t => {
  const file = fixture(t);
  const add = (title, dependsOn) => success(file, { action: 'add', title, dependsOn });
  const complete = id => success(file, { action: 'update', id, changes: { status: 'done' } });
  const { id: root } = add('Design', []);
  const { id: first } = add('Build', [root]);
  const { id: second } = add('Document', [root]);
  const release = add('Release', [first, second]);
  complete(root);
  assert.deepEqual(success(file, { action: 'list', status: 'open' }).map(issue => [issue.id, issue.blocked]),
    [[first, false], [second, false], [release.id, true]]);
  complete(second);
  failure(file, { action: 'update', id: release.id, changes: { status: 'done' } }, 'BLOCKED');
  complete(first);
  assert.deepEqual(complete(release.id), { ...release, status: 'done' });
});

test('deep acyclic stores remain editable and a cycle through the full chain is rejected', t => {
  const file = fixture(t);
  const count = 15_000;
  const id = n => 'I' + String(n).padStart(4, '0');
  const issues = Array.from({ length: count }, (_, i) => ({
    id: id(i + 1), title: 'Task', status: 'open', priority: 'normal',
    dependsOn: i + 1 === count ? [] : [id(i + 2)],
  }));
  writeFileSync(file, JSON.stringify({ version: 1, nextId: count + 1, issues }));
  failure(file, { action: 'update', id: id(count), changes: { dependsOn: [id(1)] } }, 'DEPENDENCY_CYCLE');
  assert.deepEqual(success(file, { action: 'update', id: id(count), changes: { status: 'done' } }),
    { ...issues.at(-1), status: 'done' });
});
