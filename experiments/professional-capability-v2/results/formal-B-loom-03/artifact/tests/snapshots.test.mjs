import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { expectUnchangedError, freshStore, success } from './helpers.mjs';

function issue(id, title, fields = {}) {
  return { id, title, status: 'open', priority: 'normal', dependsOn: [], ...fields };
}

test('export round-trips core fields, dependencies and the counter after a deletion', t => {
  const source = freshStore(t);
  const destination = freshStore(t);
  const first = issue('I0001', 'Build');
  const second = issue('I0002', 'Ship', { priority: 'high', dependsOn: [first.id] });
  assert.deepEqual(success(source, { action: 'add', title: ' Build ' }), first);
  assert.deepEqual(success(source, {
    action: 'add', title: 'Ship', priority: 'high', dependsOn: [first.id],
  }), second);
  const obsolete = success(source, { action: 'add', title: 'Obsolete' });
  success(source, { action: 'delete', id: obsolete.id });
  const snapshot = success(source, { action: 'export' });
  assert.deepEqual(snapshot, { version: 1, nextId: 4, issues: [first, second] });
  assert.deepEqual(success(destination, { action: 'import', data: snapshot }), { imported: 2 });
  assert.deepEqual(JSON.parse(readFileSync(destination, 'utf8')), snapshot);
  assert.deepEqual(success(destination, { action: 'export' }), snapshot);
  assert.equal(success(destination, { action: 'add', title: 'Next' }).id, 'I0004');
});

test('import replaces the store, resolves forward references and adopts the supplied next ID', t => {
  const store = freshStore(t);
  success(store, { action: 'add', title: 'Old issue' });
  const spec = issue('I0005', 'Specification', { status: 'done' });
  const build = issue('I10000', 'Build', { status: 'done', dependsOn: [spec.id] });
  const ship = issue('I0090', 'Ship', { dependsOn: [build.id] });
  const data = { version: 1, nextId: 10020, issues: [ship, build, spec] };
  assert.deepEqual(success(store, { action: 'import', data }), { imported: 3 });
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...spec, blocked: false }, { ...ship, blocked: false }, { ...build, blocked: false },
  ]);
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I10020');
  const empty = { version: 1, nextId: 31, issues: [] };
  assert.deepEqual(success(store, { action: 'import', data: empty }), { imported: 0 });
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.deepEqual(success(store, { action: 'export' }), empty);
  assert.equal(success(store, { action: 'add', title: 'First after restore' }).id, 'I0031');
});

test('invalid snapshot headers, counters, IDs and issue fields preserve the old bytes and next ID', t => {
  const store = freshStore(t);
  success(store, { action: 'add', title: 'Original' });
  const before = success(store, { action: 'export' });
  const a = issue('I0005', 'Incoming');
  const b = issue('I0006', 'Last');
  const data = { version: 1, nextId: 7, issues: [a, b] };
  const reject = candidate => expectUnchangedError(store, { action: 'import', data: candidate }, 'INVALID_INPUT');
  for (const candidate of [undefined, null, [], 3, {}, { ...data, version: 2 }, { ...data, issues: {} }]) {
    reject(candidate);
  }
  for (const key of Object.keys(data)) {
    const partial = { ...data };
    delete partial[key];
    reject(partial);
  }
  for (const nextId of [1.5, '7', 0, -1, 5, 6, 2 ** 53]) reject({ ...data, nextId });
  for (const key of Object.keys(b)) {
    const partial = { ...b };
    delete partial[key];
    reject({ ...data, issues: [a, partial] });
  }
  for (const entry of [null, [], a, { ...b, id: 'I1' }, { ...b, id: 'I0000' },
    { ...b, id: 'I00006' }, { ...b, title: ' ' }, { ...b, title: 'x'.repeat(121) },
    { ...b, priority: 'urgent' }, { ...b, status: 'later' }, { ...b, dependsOn: a.id },
    { ...b, dependsOn: [5] }, { ...b, dependsOn: ['I5'] }, { ...b, dependsOn: [a.id, a.id] },
  ]) {
    reject({ ...data, issues: [a, entry] });
  }
  assert.deepEqual(success(store, { action: 'export' }), before);
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I0002');
});

test('import checks references, cycles and completion against only the incoming graph', t => {
  const store = freshStore(t);
  const old = success(store, { action: 'add', title: 'Old issue' });
  const a = issue('I0005', 'A', { dependsOn: ['I0006'] });
  const b = issue('I0006', 'B');
  for (const [issues, code] of [
    [[a, { ...b, dependsOn: [old.id] }], 'NOT_FOUND'],
    [[a, { ...b, dependsOn: [b.id] }], 'DEPENDENCY_CYCLE'],
    [[a, { ...b, dependsOn: [a.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...a, status: 'done' }, b], 'BLOCKED'],
  ]) {
    expectUnchangedError(store, { action: 'import', data: { version: 1, nextId: 7, issues } }, code);
  }
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 2, issues: [old] });
});
