import assert from 'node:assert/strict';
import { linkSync, readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { newStore, rejectedWithoutChange, success } from './cli-helpers.mjs';

test('export and import replace a populated store and carry its future ID across deletions', t => {
  const source = newStore(t);
  const target = newStore(t);
  const a = success(source, { action: 'add', title: 'Build' });
  const b = success(source, { action: 'add', title: 'Test', dependsOn: [a.id] });
  const c = success(source, { action: 'add', title: 'Retire' });
  success(source, { action: 'delete', id: c.id });
  const snapshot = success(source, { action: 'export' });
  assert.deepEqual(snapshot, { version: 1, nextId: 4, issues: [a, b] });

  success(target, { action: 'add', title: 'Displaced' });
  const before = readFileSync(target);
  const link = target + '.previous';
  linkSync(target, link);
  // A dependent may precede its prerequisite in a snapshot.
  snapshot.issues.reverse();
  assert.deepEqual(success(target, { action: 'import', data: snapshot }), { imported: 2 });
  assert.deepEqual(readFileSync(link), before);
  assert.deepEqual(success(target, { action: 'export' }), snapshot);
  assert.deepEqual(success(target, { action: 'list' }), [
    { ...a, blocked: false }, { ...b, blocked: true }
  ]);
  assert.equal(success(target, { action: 'add', title: 'Package' }).id, 'I0004');
  const empty = { version: 1, nextId: 31, issues: [] };
  assert.deepEqual(success(target, { action: 'import', data: empty }), { imported: 0 });
  assert.deepEqual(success(target, { action: 'export' }), empty);
  assert.equal(success(target, { action: 'add', title: 'New plan' }).id, 'I0031');
});

test('invalid snapshot headers, IDs and incomplete or invalid rows preserve the original store', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Original' });
  const row = { ...first, id: 'I0007', title: 'Replacement' };
  const snapshot = { version: 1, nextId: 8, issues: [row] };
  const reject = data => rejectedWithoutChange(store, { action: 'import', data }, 'INVALID_INPUT');
  for (const invalid of [
    undefined, null, [], {}, { ...snapshot, version: 2 }, { ...snapshot, version: '1' },
    { ...snapshot, issues: undefined }, { ...snapshot, issues: {} },
    { ...snapshot, issues: [null] }, { ...snapshot, issues: [row, row] }
  ]) reject(invalid);
  for (const nextId of [undefined, '8', 8.5, 0, -1, 1, 7, 2 ** 53]) {
    reject({ ...snapshot, nextId });
  }
  for (const key of Object.keys(row)) {
    const incomplete = { ...row };
    delete incomplete[key];
    reject({ ...snapshot, issues: [incomplete] });
  }
  for (const fields of [
    { id: 7 }, { id: 'I0000' }, { id: 'I007' }, { id: 'I00007' }, { id: 'i0007' },
    { title: '  ' }, { title: 7 }, { title: 'a'.repeat(121) },
    { status: 'closed' }, { priority: 'urgent' }, { dependsOn: null },
    { dependsOn: [7] }, { dependsOn: ['I7'] }, { dependsOn: [row.id, row.id] }
  ]) reject({ ...snapshot, issues: [{ ...row, ...fields }] });

  const title = '界'.repeat(120);
  const valid = [
    { ...row, id: 'I0001', title: ' x ', status: 'done', priority: 'low' },
    { ...row, id: 'I0002', title: ' ' + title, status: 'in_progress', priority: 'high', dependsOn: ['I0001'] },
    row
  ];
  assert.deepEqual(success(store, { action: 'import', data: { ...snapshot, issues: valid } }), { imported: 3 });
  assert.deepEqual(success(store, { action: 'export' }), {
    ...snapshot, issues: [{ ...valid[0], title: 'x' }, { ...valid[1], title }, row]
  });
});

test('import rejects missing targets, self-links, indirect cycles and inconsistent done states', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Original' });
  const second = { ...first, id: 'I0002', dependsOn: [first.id] };
  const third = { ...first, id: 'I0003', dependsOn: [second.id] };
  for (const [issues, code] of [
    [[first, second, { ...third, dependsOn: ['I0030'] }], 'NOT_FOUND'],
    [[first, second, { ...third, dependsOn: [third.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...first, dependsOn: [third.id] }, second, third], 'DEPENDENCY_CYCLE'],
    [[first, second, { ...third, status: 'done' }], 'BLOCKED']
  ]) {
    rejectedWithoutChange(store, { action: 'import', data: { version: 1, nextId: 10, issues } }, code);
  }
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 2, issues: [first] });
});

test('corrupt JSON or an inconsistent on-disk graph survives reads, adds and valid imports', t => {
  const store = newStore(t);
  const issue = success(store, { action: 'add', title: 'Keep' });
  const snapshot = { version: 1, nextId: 3, issues: [issue] };
  for (const bytes of [
    '{"version":',
    JSON.stringify({ ...snapshot, issues: [{ ...issue, dependsOn: [issue.id] }] }),
    JSON.stringify({ ...snapshot, issues: [issue, { ...issue, id: 'I0002', dependsOn: [issue.id], status: 'done' }] })
  ]) {
    writeFileSync(store, bytes);
    for (const request of [
      { action: 'list' }, { action: 'export' }, { action: 'ready' },
      { action: 'add', title: 'New' }, { action: 'import', data: snapshot }
    ]) rejectedWithoutChange(store, request, 'CORRUPT_STORE');
  }
});
