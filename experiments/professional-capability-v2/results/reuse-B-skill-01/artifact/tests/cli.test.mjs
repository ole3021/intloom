import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { newStore, rejected, success } from './cli-helpers.mjs';

const fixture = new URL('../examples/release-plan.json', import.meta.url);

test('missing and initialized empty stores have empty ready queues', t => {
  const store = newStore(t);
  const empty = { version: 1, nextId: 1, issues: [] };
  assert.deepEqual(success(store, { action: 'ready' }), []);
  assert.equal(existsSync(store), false);
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.deepEqual(success(store, { action: 'export' }), empty);
  assert.deepEqual(success(store, { action: 'import', data: empty }), { imported: 0 });
  assert.deepEqual(success(store, { action: 'ready' }), []);
});

test('baseline issue operations persist defaults, filters, references and the ID counter', t => {
  const store = newStore(t);
  const parser = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(success(store, { action: 'add', title: '  Write parser  ' }), parser);
  const docs = success(store, { action: 'add', title: 'Parser guide', priority: 'high', dependsOn: [parser.id] });
  assert.deepEqual(docs, { id: 'I0002', title: 'Parser guide', priority: 'high', status: 'open', dependsOn: [parser.id] });
  const query = { action: 'list', query: 'aRsE', status: 'open', priority: 'high' };
  assert.deepEqual(success(store, query), [{ ...docs, blocked: true }]);
  rejected(store, { action: 'delete', id: parser.id }, 'REFERENCED');
  assert.deepEqual(success(store, { action: 'update', id: parser.id, changes: { status: 'done' } }), { ...parser, status: 'done' });
  assert.deepEqual(success(store, query), [{ ...docs, blocked: false }]);
  assert.deepEqual(success(store, { action: 'delete', id: docs.id }), { deleted: docs.id });
  assert.equal(success(store, { action: 'add', title: 'Publish guide' }).id, 'I0003');
});

test('the release queue reflects prerequisite changes made by other processes', t => {
  const store = newStore(t);
  const plan = JSON.parse(readFileSync(fixture, 'utf8'));
  assert.deepEqual(success(store, { action: 'import', data: plan }), { imported: plan.issues.length });
  function expectQueue(ids) {
    const before = readFileSync(store);
    const expected = ids.map(id => ({ ...plan.issues.find(issue => issue.id === id), blocked: false }));
    assert.deepEqual(success(store, { action: 'ready' }), expected);
    assert.deepEqual(readFileSync(store), before);
  }
  expectQueue(['I0003', 'I0005', 'I0004', 'I0002']);
  success(store, { action: 'update', id: 'I0003', changes: { status: 'done' } });
  expectQueue(['I0005', 'I0004', 'I0002']);
  success(store, { action: 'update', id: 'I0005', changes: { status: 'done' } });
  expectQueue(['I0006', 'I0004', 'I0002']);
});

test('ready follows priority edits, reopened prerequisites and dependency removal', t => {
  const store = newStore(t);
  const review = success(store, { action: 'add', title: 'Review build', status: 'done' });
  const sign = success(store, {
    action: 'add', title: 'Sign build', priority: 'low', status: 'in_progress', dependsOn: [review.id]
  });
  const notes = success(store, { action: 'add', title: 'Prepare notes' });
  function expectQueue(issues) {
    assert.deepEqual(success(store, { action: 'ready' }), issues.map(issue => ({ ...issue, blocked: false })));
  }
  function edit(id, changes) {
    return success(store, { action: 'update', id, changes });
  }

  expectQueue([notes, sign]);
  const urgent = edit(sign.id, { priority: 'high' });
  expectQueue([urgent, notes]);
  const reopened = edit(review.id, { status: 'open' });
  expectQueue([reopened, notes]);
  const independent = edit(sign.id, { dependsOn: [] });
  expectQueue([independent, reopened, notes]);
});

test('ready selects eligible list rows and sorts ties numerically without touching the snapshot', t => {
  const store = newStore(t);
  const issues = [
    ['I10001', 'normal', 'open', []],
    ['I10000', 'high', 'open', ['I0010']],
    ['I0003', 'high', 'in_progress', ['I0001']],
    ['I0002', 'low', 'in_progress', []],
    ['I10002', 'low', 'open', []],
    ['I9999', 'high', 'in_progress', []],
    ['I0004', 'normal', 'open', []],
    ['I0010', 'high', 'done', []],
    ['I0001', 'normal', 'open', ['I0002', 'I0010']]
  ].map(([id, priority, status, dependsOn]) => ({ id, priority, status, dependsOn, title: 'Task ' + id }));
  const snapshot = { version: 1, nextId: 10009, issues };
  success(store, { action: 'import', data: snapshot });
  const before = readFileSync(store);
  const all = success(store, { action: 'list' });
  const eligible = all.filter(issue => !issue.blocked && issue.status !== 'done');
  const ordered = ['I9999', 'I10000', 'I0004', 'I10001', 'I0002', 'I10002'];
  assert.equal(eligible.length, ordered.length);
  const expected = ordered.map(id => eligible.find(issue => issue.id === id));
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(success(store, { action: 'ready' }), expected);
    assert.deepEqual(readFileSync(store), before);
  }
  assert.deepEqual(success(store, { action: 'export' }), snapshot);
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I10009');
});

test('invalid requests and late import failures preserve the previous store', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Original' });
  const before = readFileSync(store);
  const invalidImport = {
    version: 1, nextId: 3,
    issues: [{ ...first, title: 'Replacement' }, { ...first, id: 'I0002', dependsOn: ['I0009'] }]
  };
  for (const [request, code] of [
    ['{"action":', 'INVALID_INPUT'],
    [{ action: 'unknown' }, 'INVALID_INPUT'],
    [{ action: 'update', id: first.id, changes: { dependsOn: [first.id] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'import', data: invalidImport }, 'NOT_FOUND']
  ]) {
    rejected(store, request, code);
    assert.deepEqual(readFileSync(store), before);
  }
});

test('malformed store JSON survives a rejected mutation', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: 'First task' });
  writeFileSync(store, '{"issues":');
  rejected(store, { action: 'add', title: 'Second task' }, 'CORRUPT_STORE');
  assert.equal(readFileSync(store, 'utf8'), '{"issues":');
});
