import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fixture, invoke } from './cli-helpers.mjs';

test('missing store is empty; add creates parents and survives a restart', (t) => {
  const store = join(fixture(t), 'nested folder', 'tracker', 'issues.json');
  assert.deepEqual(invoke(store, { action: 'list' }), []);
  assert.deepEqual(invoke(store, { action: 'export' }), { version: 1, nextId: 1, issues: [] });
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(invoke(store, { action: 'add', title: '  Write parser  ' }), issue);
  JSON.parse(readFileSync(store, 'utf8'));
  assert.deepEqual(invoke(store, { action: 'list' }), [{ ...issue, blocked: false }]);
  assert.deepEqual(invoke(store, { action: 'export' }), { version: 1, nextId: 2, issues: [issue] });
});

test('marking a dependency done unblocks its dependent; a done dependent prevents reopening', (t) => {
  const store = join(fixture(t), 'issues.json');
  const a = invoke(store, { action: 'add', title: 'Parse' });
  const b = invoke(store, { action: 'add', title: 'Ship parser', priority: 'high', dependsOn: [a.id] });
  const filtered = { action: 'list', query: 'PaRs', priority: 'high', status: 'open' };
  assert.deepEqual(invoke(store, filtered), [{ ...b, blocked: true }]);
  const setStatus = (id, status) => ({ action: 'update', id, changes: { status } });
  invoke(store, setStatus(b.id, 'done'), 'BLOCKED');
  assert.deepEqual(invoke(store, setStatus(a.id, 'done')), { ...a, status: 'done' });
  assert.deepEqual(invoke(store, filtered), [{ ...b, blocked: false }]);
  invoke(store, setStatus(b.id, 'done'));
  const before = readFileSync(store);
  invoke(store, setStatus(a.id, 'in_progress'), 'BLOCKED');
  assert.deepEqual(readFileSync(store), before);
});

test('a rejected import or malformed request preserves the snapshot and the allocator', (t) => {
  const store = join(fixture(t), 'issues.json');
  const issue = { id: 'I0042', title: 'Imported', status: 'open', priority: 'low', dependsOn: [] };
  const snapshot = { version: 1, nextId: 50, issues: [issue] };
  assert.deepEqual(invoke(store, { action: 'import', data: snapshot }), { imported: 1 });
  const before = readFileSync(store);
  const bad = { ...snapshot, issues: [issue, { ...issue, id: 'I0043', dependsOn: ['I0043'] }] };
  invoke(store, { action: 'import', data: bad }, 'DEPENDENCY_CYCLE');
  assert.deepEqual(readFileSync(store), before);
  invoke(store, '{"action":', 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), before);
  assert.deepEqual(invoke(store, { action: 'export' }), snapshot);
  assert.deepEqual(invoke(store, { action: 'delete', id: issue.id }), { deleted: issue.id });
  assert.equal(invoke(store, { action: 'add', title: 'Next' }).id, 'I0050');
});

test('add reports corrupt store JSON and preserves the original file', (t) => {
  const store = join(fixture(t), 'issues.json');
  writeFileSync(store, '{"version":');
  invoke(store, { action: 'add', title: 'Preserve original' }, 'CORRUPT_STORE');
  assert.equal(readFileSync(store, 'utf8'), '{"version":');
});
