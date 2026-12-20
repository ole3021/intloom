import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { failure, newStore, success } from './cli-helper.mjs';

const build = { id: 'I0007', title: 'Build', status: 'in_progress', priority: 'high', dependsOn: [] };
const sign = { id: 'I0002', title: 'Sign', status: 'open', priority: 'normal', dependsOn: [build.id] };
const snapshot = { version: 1, nextId: 42, issues: [build, sign] };

test('export is read-only and import replaces all records and the allocation counter', t => {
  const store = newStore(t);
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 1, issues: [] });
  assert.equal(existsSync(dirname(store)), false);
  success(store, { action: 'add', title: 'Obsolete task' });
  // The dependent appears first, so references must be resolved across the entire snapshot.
  const data = { ...snapshot, issues: [sign, build] };
  assert.deepEqual(success(store, { action: 'import', data }), { imported: 2 });
  const before = readFileSync(store);
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...sign, blocked: true }, { ...build, blocked: false },
  ]);
  assert.deepEqual(success(store, { action: 'export' }), data);
  assert.deepEqual(readFileSync(store), before);
  assert.equal(success(store, { action: 'add', title: 'Next task' }).id, 'I0042');
  const empty = { version: 1, nextId: 3, issues: [] };
  assert.deepEqual(success(store, { action: 'import', data: empty }), { imported: 0 });
  assert.deepEqual(success(store, { action: 'export' }), empty);
  assert.equal(success(store, { action: 'add', title: 'New plan' }).id, 'I0003');
});

test('malformed snapshots reject the entire import and preserve the prior store', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: 'Keep me' });
  const before = readFileSync(store);
  const invalidData = [
    undefined, null, [], {}, { ...snapshot, version: 2 }, { ...snapshot, issues: {} },
    { version: 1, nextId: 1 }, { nextId: 42, issues: [] }, { version: 1, issues: [] },
    ...[0, -1, 3.5, '42', 7, 6].map(nextId => ({ ...snapshot, nextId })),
    { ...snapshot, issues: [build, build] }, { ...snapshot, issues: [build, null] },
  ];
  for (const field of Object.keys(sign)) {
    const incomplete = { ...sign };
    delete incomplete[field];
    invalidData.push({ ...snapshot, issues: [build, incomplete] });
  }
  for (const fields of [
    { id: 'I0' }, { id: 'I0000' }, { id: 'I00002' }, { id: 2 }, { title: '' },
    { title: 'X'.repeat(121) }, { status: 'resolved' }, { priority: 'urgent' },
    { dependsOn: build.id }, { dependsOn: [1] }, { dependsOn: [build.id, build.id] },
  ]) {
    invalidData.push({ ...snapshot, issues: [build, { ...sign, ...fields }] });
  }
  for (const data of invalidData) {
    failure(store, { action: 'import', data }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  assert.equal(success(store, { action: 'add', title: 'Next task' }).id, 'I0002');
});

test('invalid graphs have specific import errors and count as corruption when already on disk', t => {
  const store = newStore(t);
  success(store, { action: 'import', data: snapshot });
  const before = readFileSync(store);
  const publish = { ...sign, id: 'I0010', dependsOn: [sign.id] };
  for (const [issues, code] of [
    [[sign], 'NOT_FOUND'],
    [[{ ...build, dependsOn: [build.id] }], 'DEPENDENCY_CYCLE'],
    [[publish, { ...build, dependsOn: [publish.id] }, sign], 'DEPENDENCY_CYCLE'],
    [[{ ...sign, status: 'done' }, build], 'BLOCKED'],
  ]) {
    const data = { ...snapshot, issues };
    failure(store, { action: 'import', data }, code);
    assert.deepEqual(readFileSync(store), before);
    const damaged = newStore(t);
    mkdirSync(dirname(damaged), { recursive: true });
    const bytes = JSON.stringify(data, null, 2);
    writeFileSync(damaged, bytes);
    for (const request of [{ action: 'export' }, { action: 'import', data: snapshot }]) {
      failure(damaged, request, 'CORRUPT_STORE');
      assert.equal(readFileSync(damaged, 'utf8'), bytes);
    }
  }
});
