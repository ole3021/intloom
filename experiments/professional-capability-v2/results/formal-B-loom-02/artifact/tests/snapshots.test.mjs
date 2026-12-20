import assert from 'node:assert/strict';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { failure, fixture, success } from './helpers.mjs';

test('export and import carry the next unused ID across deletions and atomic replacement', t => {
  const source = fixture(t);
  const target = fixture(t, 'backup', 'nested');
  const retained = success(source, { action: 'add', title: 'Retain' });
  const removed = success(source, { action: 'add', title: 'Remove' });
  success(source, { action: 'delete', id: removed.id });
  const data = success(source, { action: 'export' });
  assert.deepEqual(data, { version: 1, nextId: 3, issues: [retained] });
  assert.deepEqual(success(target, { action: 'import', data }), { imported: 1 });
  assert.deepEqual(success(target, { action: 'export' }), data);
  assert.equal(success(target, { action: 'add', title: 'After restore' }).id, 'I0003');

  const before = readFileSync(target);
  const fd = openSync(target, 'r');
  const empty = { version: 1, nextId: 19, issues: [] };
  try {
    assert.deepEqual(success(target, { action: 'import', data: empty }), { imported: 0 });
    assert.deepEqual(readFileSync(fd), before);
  } finally {
    closeSync(fd);
  }
  assert.deepEqual(JSON.parse(readFileSync(target)), empty);
  assert.deepEqual(success(target, { action: 'export' }), empty);
  assert.equal(success(target, { action: 'add', title: 'After empty import' }).id, 'I0019');
});

// Each rejected candidate must preserve both the exact file and its public export.
function checkRejectedImports(file) {
  const saved = success(file, { action: 'export' });
  const bytes = readFileSync(file);
  return (data, code) => {
    failure(file, { action: 'import', data }, code);
    assert.deepEqual(readFileSync(file), bytes);
    assert.deepEqual(success(file, { action: 'export' }), saved);
  };
}

test('imports validate the envelope, counter and every required core field', t => {
  const file = fixture(t);
  const saved = success(file, { action: 'add', title: 'Retain' });
  const reject = checkRejectedImports(file);
  const data = { version: 1, nextId: 9, issues: [saved] };
  for (const invalid of [
    undefined, null, [], 1, {}, { nextId: 9, issues: [] }, { version: 1, issues: [] },
    { version: 1, nextId: 9 }, { ...data, version: '1' }, { ...data, version: 2 },
    { ...data, issues: {} }, { ...data, nextId: 1 }, { ...data, nextId: '9' },
    { ...data, nextId: 1.5 }, { ...data, nextId: 0, issues: [] },
    { ...data, issues: [{ ...saved, id: 'I0010' }] },
  ]) reject(invalid, 'INVALID_INPUT');

  const second = { ...saved, id: 'I0004', title: 'Second' };
  for (const field of Object.keys(second)) {
    const partial = { ...second };
    delete partial[field];
    reject({ ...data, issues: [saved, partial] }, 'INVALID_INPUT');
  }
  for (const invalid of [
    null, [], saved, ...['I4', 'I00004', 'I0000', 'I00AB', 4].map(id => ({ ...second, id })),
    ...['', '   ', 'x'.repeat(121), null, 42].map(title => ({ ...second, title })),
    { ...second, status: 'closed' }, { ...second, priority: null }, { ...second, priority: 'top' },
    ...[saved.id, [4], ['bad'], [saved.id, saved.id]].map(dependsOn => ({ ...second, dependsOn })),
  ]) reject({ ...data, issues: [saved, invalid] }, 'INVALID_INPUT');
  assert.equal(success(file, { action: 'add', title: 'After rejection' }).id, 'I0002');
});

test('imports resolve references exclusively within the complete candidate graph', t => {
  const file = fixture(t);
  const old = success(file, { action: 'add', title: 'Replaced on success only' });
  const reject = checkRejectedImports(file);
  const a = { ...old, id: 'I0003' };
  const b = { ...old, id: 'I0004' };
  for (const [issues, code] of [
    [[a, { ...b, dependsOn: [old.id] }], 'NOT_FOUND'],
    [[a, { ...b, dependsOn: [a.id, a.id] }], 'INVALID_INPUT'],
    [[a, { ...b, dependsOn: [b.id] }], 'DEPENDENCY_CYCLE'],
    [[a, { ...b, dependsOn: ['I0005'] }, { ...b, id: 'I0005', dependsOn: [b.id] }], 'DEPENDENCY_CYCLE'],
    [[a, { ...b, status: 'done', dependsOn: [a.id] }], 'BLOCKED'],
  ]) reject({ version: 1, nextId: 9, issues }, code);
  assert.equal(success(file, { action: 'add', title: 'After rejection' }).id, 'I0002');
});

test('export and import preserve corrupted JSON and invalid on-disk graphs', t => {
  const file = fixture(t);
  const data = { version: 1, nextId: 1, issues: [] };
  const issue = { id: 'I0001', title: 'A', status: 'open', priority: 'normal', dependsOn: ['I0001'] };
  for (const bytes of [
    Buffer.from('{"issues":['), Buffer.from(JSON.stringify({ ...data, nextId: 2, issues: [issue] })),
  ]) {
    writeFileSync(file, bytes);
    for (const request of [{ action: 'export' }, { action: 'import', data }]) {
      failure(file, request, 'CORRUPT_STORE');
      assert.deepEqual(readFileSync(file), bytes);
    }
  }
});
