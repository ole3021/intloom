import assert from 'node:assert/strict';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fixture, invoke } from './cli-helpers.mjs';

test('CRUD persists core fields and the allocator across processes', (t) => {
  const parent = join(fixture(t), 'nested folder', 'data');
  const store = join(parent, 'issues.json');
  assert.deepEqual(invoke(store, { action: 'list' }), []);
  assert.equal(existsSync(parent), false);

  const first = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(invoke(store, { action: 'add', title: ' Write parser ' }), first);
  const snapshot = () => JSON.parse(readFileSync(store, 'utf8'));
  assert.deepEqual(snapshot(), { version: 1, nextId: 2, issues: [first] });

  const second = invoke(store, { action: 'add', title: 'Review' });
  assert.equal(second.id, 'I0002');
  const expected = { ...first, priority: 'high' };
  assert.deepEqual(invoke(store, { action: 'update', id: first.id, changes: { priority: 'high' } }), expected);
  assert.deepEqual(snapshot().issues, [expected, second]);
  assert.deepEqual(invoke(store, { action: 'list' }), [expected, second].map(i => ({ ...i, blocked: false })));
  assert.deepEqual(invoke(store, { action: 'delete', id: second.id }), { deleted: 'I0002' });
  assert.deepEqual(snapshot(), { version: 1, nextId: 3, issues: [expected] });
  assert.equal(invoke(store, { action: 'add', title: 'Release' }).id, 'I0003');
  for (const id of ['I0001', 'I0003']) invoke(store, { action: 'delete', id });
  assert.deepEqual(invoke(store, { action: 'list' }), []);
  assert.equal(invoke(store, { action: 'add', title: 'Start again' }).id, 'I0004');
});

test('mutations atomically replace the JSON file', (t) => {
  const store = join(fixture(t), 'issues.json');
  const first = invoke(store, { action: 'add', title: 'First' });
  for (const request of [
    { action: 'add', title: 'Another' },
    { action: 'update', id: first.id, changes: { title: 'Renamed' } },
    { action: 'delete', id: first.id },
    { action: 'import', data: { version: 1, nextId: 25, issues: [first] } }
  ]) {
    const before = readFileSync(store);
    const fd = openSync(store, 'r');
    try {
      invoke(store, request);
      assert.deepEqual(readFileSync(fd), before);
      const after = readFileSync(store);
      assert.notDeepEqual(after, before);
      const issues = JSON.parse(after).issues;
      assert.deepEqual(invoke(store, { action: 'list' }), issues.map(i => ({ ...i, blocked: false })));
    } finally {
      closeSync(fd);
    }
  }
});

test('list combines status, priority and case-insensitive substring filters', (t) => {
  const store = join(fixture(t), 'issues.json');
  for (const [title, status, priority] of [
    ['Build Parser', 'open', 'high'],
    ['Test PARSER', 'done', 'high'],
    ['Write parser', 'open', 'low'],
    ['Review lexer', 'open', 'high']
  ]) invoke(store, { action: 'add', title, status, priority });
  const ids = filters => invoke(store, { action: 'list', ...filters }).map(issue => issue.id);
  assert.deepEqual(ids({}), ['I0001', 'I0002', 'I0003', 'I0004']);
  assert.deepEqual(ids({ status: 'open' }), ['I0001', 'I0003', 'I0004']);
  assert.deepEqual(ids({ priority: 'high' }), ['I0001', 'I0002', 'I0004']);
  assert.deepEqual(ids({ query: 'aRs' }), ['I0001', 'I0002', 'I0003']);
  assert.deepEqual(ids({ query: 'aRs', status: 'open', priority: 'high' }), ['I0001']);
  assert.deepEqual(ids({ query: 'grammar' }), []);
  for (const filter of [{ status: 'closed' }, { priority: null }, { query: 0 }]) {
    invoke(store, { action: 'list', ...filter }, 'INVALID_INPUT');
  }
});

test('list matches Unicode case variants and treats query punctuation literally', (t) => {
  const store = join(fixture(t), 'issues.json');
  const titles = ['ΟΣ [v1.0]', 'Straße (QA)', 'İzmir', 'Kır'];
  for (const title of titles) invoke(store, { action: 'add', title });
  for (const [query, expected] of [
    ['σ [V1.0]', [titles[0]]], ['STRASSE (qa)', [titles[1]]],
    ['i\u0307Z', [titles[2]]], ['KIR', []], ['.*', []], ['[', [titles[0]]]
  ]) {
    assert.deepEqual(invoke(store, { action: 'list', query }).map(issue => issue.title), expected, query);
  }
});

test('list orders by numeric ID across the four-digit boundary', (t) => {
  const store = join(fixture(t), 'issues.json');
  const template = { title: 'Review', status: 'open', priority: 'normal', dependsOn: [] };
  const issues = ['I10000', 'I9999', 'I0002'].map(id => ({ ...template, id }));
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10003, issues }));
  assert.deepEqual(invoke(store, { action: 'list' }).map(i => i.id), ['I0002', 'I9999', 'I10000']);
  assert.equal(invoke(store, { action: 'add', title: 'Next' }).id, 'I10003');
});
