import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { newStore, success } from './cli-helper.mjs';

test('ready reflects release work created and updated by separate CLI processes', t => {
  const store = newStore(t);
  const ready = () => success(store, { action: 'ready' });
  assert.deepEqual(ready(), []);
  assert.equal(existsSync(dirname(store)), false);
  const plan = JSON.parse(readFileSync(new URL('../examples/release-plan.json', import.meta.url)));
  for (const { id, ...fields } of plan.issues) {
    assert.deepEqual(success(store, { action: 'add', ...fields }), { id, ...fields });
  }
  function checkQueue(ids) {
    const before = readFileSync(store);
    const listed = success(store, { action: 'list' });
    const expected = ids.map(id => listed.find(row => row.id === id));
    assert.deepEqual(ready(), expected);
    assert.deepEqual(ready(), expected);
    assert.deepEqual(readFileSync(store), before);
  }
  checkQueue(['I0002', 'I0005', 'I0004', 'I0006']);
  success(store, { action: 'update', id: 'I0002', changes: { status: 'done' } });
  checkQueue(['I0003', 'I0005', 'I0004', 'I0006']);
});

test('ready preserves an empty snapshot and breaks all priority ties by ID', t => {
  const store = newStore(t);
  const empty = { version: 1, nextId: 10001, issues: [] };
  const issues = [
    ['I0007', 'low'], ['I0008', 'high'], ['I0005', 'normal'],
    ['I0001', 'low'], ['I10000', 'high'], ['I0004', 'normal'],
  ].map(([id, priority]) => ({ id, title: id, priority, status: 'open', dependsOn: [] }));
  for (const records of [[], issues, issues.toReversed()]) {
    const data = { ...empty, issues: records };
    success(store, { action: 'import', data });
    const bytes = readFileSync(store);
    const inode = statSync(store).ino;
    const rows = success(store, { action: 'ready' });
    assert.deepEqual(rows.map(row => row.id),
      records.length ? ['I0008', 'I10000', 'I0004', 'I0005', 'I0001', 'I0007'] : []);
    assert.deepEqual(success(store, { action: 'ready' }), rows);
    assert.deepEqual(success(store, { action: 'export' }), data);
    assert.deepEqual(readFileSync(store), bytes);
    assert.equal(statSync(store).ino, inode);
  }
});

test('ready returns an empty array for missing and empty stores', t => {
  const store = newStore(t);
  assert.deepEqual(success(store, { action: 'ready' }), []);
  success(store, { action: 'import', data: { version: 1, nextId: 4, issues: [] } });
  assert.deepEqual(success(store, { action: 'ready' }), []);
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 4, issues: [] });
});

test('ready orders eligible tasks and picks up a prerequisite completed in another process', t => {
  const store = newStore(t);
  const file = new URL('../examples/release-plan.json', import.meta.url);
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  // Import out of order so ties cannot be resolved by insertion order.
  const imported = { ...plan, issues: [...plan.issues].reverse() };
  assert.deepEqual(success(store, { action: 'import', data: imported }), { imported: plan.issues.length });
  function setStatus(id, status) {
    const expected = plan.issues.find(issue => issue.id === id);
    expected.status = status;
    assert.deepEqual(success(store, { action: 'update', id, changes: { status } }), expected);
  }
  function checkQueue(ids) {
    const before = readFileSync(store);
    const rows = success(store, { action: 'ready' });
    assert.deepEqual(rows, ids.map(id => ({ ...plan.issues.find(issue => issue.id === id), blocked: false })));
    const listed = success(store, { action: 'list' });
    assert.deepEqual(listed.map(row => row.id), plan.issues.map(issue => issue.id));
    assert.deepEqual(rows.map(row => row.id).sort(),
      listed.filter(row => row.status !== 'done' && !row.blocked).map(row => row.id));
    assert.deepEqual(readFileSync(store), before);
  }
  checkQueue(['I0002', 'I0005', 'I0004', 'I0006']);
  setStatus('I0002', 'done');
  checkQueue(['I0003', 'I0005', 'I0004', 'I0006']);
  setStatus('I0005', 'done');
  checkQueue(['I0003', 'I0004', 'I0006']);
  setStatus('I0003', 'done');
  checkQueue(['I0004', 'I0006']);
  setStatus('I0004', 'done');
  checkQueue(['I0007', 'I0006']);
  setStatus('I0004', 'in_progress');
  checkQueue(['I0004', 'I0006']);
});
