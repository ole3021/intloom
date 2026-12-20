import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { assertRejectedWithoutChange, fixture, invoke } from './cli-helpers.mjs';

function issue(id, fields = {}) {
  return { id, title: 'Task ' + id, status: 'open', priority: 'normal', dependsOn: [], ...fields };
}

test('import replaces a populated store, resolves forward references and restores the saved allocator', t => {
  const dir = fixture(t);
  const store = join(dir, 'primary.json');
  const copy = join(dir, 'restored', 'copy.json');
  invoke(store, { action: 'add', title: 'Old issue' });
  const release = issue('I0009', { dependsOn: ['I0012', 'I0003'] });
  const build = issue('I0003', { status: 'in_progress' });
  const review = issue('I0012', { status: 'done' });
  const data = { version: 1, nextId: 42, issues: [release, build, review] };
  assert.deepEqual(invoke(store, { action: 'import', data }), { imported: 3 });
  assert.deepEqual(invoke(store, { action: 'list' }), [
    { ...build, blocked: false }, { ...release, blocked: true }, { ...review, blocked: false }
  ]);
  const updated = invoke(store, { action: 'update', id: build.id, changes: { status: 'done' } });
  const last = invoke(store, { action: 'add', title: 'Temporary' });
  assert.equal(last.id, 'I0042');
  invoke(store, { action: 'delete', id: last.id });
  const snapshot = invoke(store, { action: 'export' });
  const orderedIssues = snapshot.issues.toSorted((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual({ ...snapshot, issues: orderedIssues }, { version: 1, nextId: 43, issues: [updated, release, review] });
  assert.deepEqual(invoke(copy, { action: 'import', data: snapshot }), { imported: 3 });
  assert.deepEqual(invoke(copy, { action: 'export' }), snapshot);
  assert.equal(invoke(copy, { action: 'add', title: 'Restored' }).id, 'I0043');

  const empty = { version: 1, nextId: 7, issues: [] };
  assert.deepEqual(invoke(store, { action: 'import', data: empty }), { imported: 0 });
  assert.deepEqual(invoke(store, { action: 'export' }), empty);
  assert.equal(invoke(store, { action: 'add', title: 'New history' }).id, 'I0007');
});

test('import validates the complete schema including the last issue before replacement', t => {
  const store = join(fixture(t), 'issues.json');
  invoke(store, { action: 'add', title: 'Keep' });
  const first = issue('I0004');
  const last = issue('I0012', { dependsOn: [first.id] });
  const valid = { version: 1, nextId: 20, issues: [first, last] };
  const reject = data => assertRejectedWithoutChange(store, { action: 'import', data }, 'INVALID_INPUT');
  for (const data of [undefined, null, [], 'text', {}]) reject(data);
  for (const [key, values] of [
    ['version', [undefined, '1', 2]],
    ['nextId', [undefined, null, '20', 0, 8, 12, 13.5, Number.MAX_SAFE_INTEGER + 1]],
    ['issues', [undefined, null, {}]]
  ]) {
    for (const value of values) reject({ ...valid, [key]: value });
  }
  for (const record of [null, 'text', [], {}]) reject({ ...valid, issues: [first, record] });
  for (const [key, values] of [
    ['id', [undefined, null, 12, 'I0', 'I0000', 'I001', 'I00012', 'X0012', first.id]],
    ['title', [undefined, 12, '  ', 'a'.repeat(121)]],
    ['status', [undefined, null, 'closed']],
    ['priority', [undefined, null, 'urgent']],
    ['dependsOn', [undefined, first.id, null, [4], ['I4'], [first.id, first.id]]]
  ]) {
    for (const value of values) reject({ ...valid, issues: [first, { ...last, [key]: value }] });
  }
  assert.equal(invoke(store, { action: 'add', title: 'Next' }).id, 'I0002');
});

test('import rejects missing references, cycles and done issues with unfinished dependencies', t => {
  const store = join(fixture(t), 'issues.json');
  const old = invoke(store, { action: 'add', title: 'Only exists in the old store' });
  const a = issue('I0002');
  const b = issue('I0003', { dependsOn: [a.id] });
  const c = issue('I0004', { dependsOn: [b.id] });
  for (const [code, issues] of [
    ['NOT_FOUND', [b, { ...a, dependsOn: [old.id] }]],
    ['DEPENDENCY_CYCLE', [b, { ...a, dependsOn: [a.id] }]],
    ['DEPENDENCY_CYCLE', [b, c, { ...a, dependsOn: [c.id] }]],
    ['BLOCKED', [{ ...b, status: 'done' }, a]],
    ['BLOCKED', [{ ...b, status: 'done' }, { ...a, status: 'in_progress' }]]
  ]) {
    assertRejectedWithoutChange(store, { action: 'import', data: { version: 1, nextId: 8, issues } }, code);
  }
  assert.equal(invoke(store, { action: 'add', title: 'Next' }).id, 'I0002');
});
