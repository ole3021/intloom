import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { failure, newStore, success } from './cli-helper.mjs';

test('baseline actions share a store and preserve the future ID counter', t => {
  const store = newStore(t);
  assert.deepEqual(success(store, { action: 'list' }), []);
  const first = success(store, { action: 'add', title: '  Prepare build  ' });
  assert.deepEqual(first, {
    id: 'I0001', title: 'Prepare build', status: 'open', priority: 'normal', dependsOn: [],
  });
  const changes = { status: 'in_progress', priority: 'high' };
  assert.deepEqual(success(store, { action: 'update', id: first.id, changes }), { ...first, ...changes });
  const second = success(store, { action: 'add', title: 'Prepare docs' });
  assert.equal(second.id, 'I0002');
  assert.deepEqual(success(store, { action: 'list', query: 'PARE', status: 'in_progress', priority: 'high' }), [
    { ...first, ...changes, blocked: false },
  ]);
  assert.deepEqual(success(store, { action: 'delete', id: second.id }), { deleted: second.id });
  const data = success(store, { action: 'export' });
  assert.deepEqual(data, { version: 1, nextId: 3, issues: [{ ...first, ...changes }] });
  const copy = newStore(t);
  assert.deepEqual(success(copy, { action: 'import', data }), { imported: 1 });
  assert.deepEqual(success(copy, { action: 'export' }), data);
  assert.equal(success(copy, { action: 'add', title: 'Prepare signing' }).id, 'I0003');
});

test('invalid requests and imports preserve the last valid store', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Existing work' });
  const before = readFileSync(store);
  const invalid = { ...first, id: 'I0002', dependsOn: [first.id, first.id] };
  for (const request of [
    '{',
    { action: 'update', id: first.id, changes: { priority: 'urgent' } },
    { action: 'import', data: { version: 1, nextId: 3, issues: [first, invalid] } },
  ]) {
    failure(store, request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
});

test('corrupt store JSON survives a failed mutation', t => {
  const store = newStore(t);
  mkdirSync(dirname(store), { recursive: true });
  writeFileSync(store, '{broken');
  failure(store, { action: 'add', title: 'Candidate' }, 'CORRUPT_STORE');
  assert.equal(readFileSync(store, 'utf8'), '{broken');
});
