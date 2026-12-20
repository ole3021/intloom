import assert from 'node:assert/strict';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { client } from './client.mjs';

function issue(id, fields = {}) {
  return { id, title: 'Release task ' + id, status: 'open', priority: 'normal', dependsOn: [], ...fields };
}

test('import atomically replaces a populated store and resolves forward references across ID gaps', t => {
  const cli = client(t);
  cli.success({ action: 'add', title: 'Previous release' });
  const prerequisite = issue('I0004', { status: 'done' });
  const dependent = issue('I0021', { dependsOn: [prerequisite.id] });
  const data = { version: 1, nextId: 88, issues: [dependent, prerequisite] };
  const previous = readFileSync(cli.store);
  const handle = openSync(cli.store, 'r');
  try {
    assert.deepEqual(cli.success({ action: 'import', data }), { imported: 2 });
    assert.deepEqual(readFileSync(handle), previous);
    const saved = JSON.parse(readFileSync(cli.store));
    assert.equal(saved.version, data.version);
    assert.equal(saved.nextId, data.nextId);
    assert.deepEqual(new Set(saved.issues), new Set(data.issues));
  } finally {
    closeSync(handle);
  }
  assert.deepEqual(cli.success({ action: 'list' }), [
    { ...prerequisite, blocked: false }, { ...dependent, blocked: false }
  ]);
  assert.equal(cli.success({ action: 'add', title: 'Next release' }).id, 'I0088');
});

test('export round-trips core fields and the counter after deletion of the highest ID', t => {
  const source = client(t);
  const root = source.success({ action: 'add', title: ' Build ' });
  const child = source.success({
    action: 'add', title: 'Package', status: 'in_progress', priority: 'high', dependsOn: [root.id]
  });
  assert.deepEqual(child, issue('I0002', {
    title: 'Package', status: 'in_progress', priority: 'high', dependsOn: ['I0001']
  }));
  const last = source.success({ action: 'add', title: 'Old release' });
  source.success({ action: 'delete', id: last.id });
  const data = source.success({ action: 'export' });
  assert.deepEqual(data, { version: 1, nextId: 4, issues: [root, child] });
  const restored = client(t);
  assert.deepEqual(restored.success({ action: 'import', data }), { imported: 2 });
  assert.deepEqual(restored.success({ action: 'export' }), data);
  for (const cli of [source, restored]) {
    assert.equal(cli.success({ action: 'add', title: 'New release' }).id, 'I0004');
  }
});

test('import rejects malformed snapshots, fields and graphs without changing any stored bytes', t => {
  const cli = client(t);
  cli.success({ action: 'add', title: 'Keep me' });
  const bytes = readFileSync(cli.store);
  const first = issue('I0002');
  const last = issue('I0003', { dependsOn: [first.id] });
  const data = { version: 1, nextId: 4, issues: [first, last] };
  function reject(snapshot, code = 'INVALID_INPUT') {
    cli.failure({ action: 'import', data: snapshot }, code);
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
  for (const invalid of [
    undefined, null, [], {}, { ...data, version: undefined }, { ...data, version: 2 },
    { ...data, issues: null }, { ...data, issues: {} }, { ...data, issues: [first, null] }
  ]) reject(invalid);
  for (const nextId of [undefined, null, 0, -1, 1.5, '4', 2, 3, Number.MAX_SAFE_INTEGER + 1]) {
    reject({ ...data, nextId });
  }
  for (const fields of [
    ...Object.keys(last).map(key => ({ [key]: undefined })),
    { id: first.id }, { id: 'I2' }, { id: 'I0000' }, { id: 'I00003' }, { id: 3 },
    { title: ' ' }, { title: 'x'.repeat(121) }, { title: 3 }, { status: 'closed' }, { priority: 'urgent' },
    { dependsOn: first.id }, { dependsOn: [2] }, { dependsOn: [first.id, first.id] }
  ]) reject({ ...data, issues: [first, { ...last, ...fields }] });
  // I0001 exists in the old store only. References must resolve inside the replacement.
  reject({ ...data, issues: [first, { ...last, dependsOn: ['I0001'] }] }, 'NOT_FOUND');
  reject({ ...data, issues: [first, { ...last, dependsOn: [last.id] }] }, 'DEPENDENCY_CYCLE');
  const third = issue('I0001', { dependsOn: [last.id] });
  reject({ ...data, issues: [last, third, { ...first, dependsOn: [third.id] }] }, 'DEPENDENCY_CYCLE');
  reject({ ...data, issues: [first, { ...last, status: 'done' }] }, 'BLOCKED');
  const complete = [first, last].map(row => ({ ...row, status: 'done' }));
  assert.deepEqual(cli.success({ action: 'import', data: { ...data, issues: complete } }), { imported: 2 });
});

test('updates validate cycles and completed dependents against the resulting graph', t => {
  const cli = client(t);
  cli.failure({ action: 'add', title: 'Self', dependsOn: ['I0001'] }, 'DEPENDENCY_CYCLE');
  const build = cli.success({ action: 'add', title: 'Build' }).id;
  const testId = cli.success({ action: 'add', title: 'Test', status: 'in_progress', dependsOn: [build] }).id;
  const ship = cli.success({ action: 'add', title: 'Ship', dependsOn: [testId] }).id;
  function rejected(input, code) {
    const before = readFileSync(cli.store);
    cli.failure(input, code);
    assert.deepEqual(readFileSync(cli.store), before);
  }
  rejected({ action: 'update', id: build, changes: { dependsOn: [ship] } }, 'DEPENDENCY_CYCLE');
  rejected({ action: 'add', title: 'Publish', status: 'done', dependsOn: [build] }, 'BLOCKED');
  rejected({ action: 'update', id: ship, changes: { status: 'done' } }, 'BLOCKED');
  for (const id of [build, testId, ship]) cli.success({ action: 'update', id, changes: { status: 'done' } });
  for (const status of ['open', 'in_progress']) {
    rejected({ action: 'update', id: build, changes: { status } }, 'BLOCKED');
  }
  const audit = cli.success({ action: 'add', title: 'Audit' }).id;
  rejected({ action: 'update', id: ship, changes: { dependsOn: [audit] } }, 'BLOCKED');
  cli.success({ action: 'update', id: ship, changes: { status: 'open', dependsOn: [audit] } });
  cli.success({ action: 'update', id: testId, changes: { status: 'in_progress' } });
  assert.deepEqual(cli.success({ action: 'ready' }).map(row => row.id), [testId, audit]);
});

test('long dependency chains can be validated without recursive stack limits', t => {
  const cli = client(t);
  const issues = [];
  for (let i = 1; i <= 12000; i++) {
    issues.push(issue('I' + String(i).padStart(4, '0'), {
      status: i === 12000 ? 'open' : 'done',
      dependsOn: i === 1 ? [] : [issues[i - 2].id]
    }));
  }
  const leaf = issues.at(-1);
  mkdirSync(dirname(cli.store), { recursive: true });
  writeFileSync(cli.store, JSON.stringify({ version: 1, nextId: 12003, issues: issues.reverse() }));
  assert.deepEqual(cli.success({ action: 'ready' }), [{ ...leaf, blocked: false }]);
  cli.failure({ action: 'update', id: 'I0001', changes: { dependsOn: [leaf.id] } }, 'DEPENDENCY_CYCLE');
  assert.equal(cli.success({ action: 'add', title: 'Review' }).id, 'I12003');
});
