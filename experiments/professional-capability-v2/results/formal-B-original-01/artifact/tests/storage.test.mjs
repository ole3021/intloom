import assert from 'node:assert/strict';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { expectError, expectSuccess, invokeAsync, newStore } from './helpers.mjs';

const first = { id: 'I0001', title: 'First', priority: 'normal', status: 'open', dependsOn: [] };

test('a store can use a full-length filename and survive a second writer', t => {
  const store = join(dirname(newStore(t)), 's'.repeat(250) + '.json');
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const second = { ...first, id: 'I0002', title: 'Second' };
  expectSuccess(store, { action: 'add', title: second.title }, second);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 3, issues: [first, second] });
});

test('malformed store bytes survive all six commands', t => {
  const store = newStore(t);
  mkdirSync(dirname(store), { recursive: true });
  const truncated = '{"version":1, "nextId":';
  writeFileSync(store, truncated);
  for (const request of [
    { action: 'list' }, { action: 'add', title: 'Second' },
    { action: 'update', id: first.id, changes: { priority: 'high' } }, { action: 'delete', id: first.id },
    { action: 'export' }, { action: 'import', data: { version: 1, nextId: 1, issues: [] } }
  ]) {
    expectError(store, request, 'CORRUPT_STORE');
    assert.equal(readFileSync(store, 'utf8'), truncated);
  }
});

test('invalid persisted fields and ID counters cannot be overwritten', t => {
  const store = newStore(t);
  mkdirSync(dirname(store), { recursive: true });
  for (const state of [
    null, {}, { version: 1, nextId: 1, issues: [first] },
    { version: 1, nextId: 2, issues: [first, first] },
    { version: 1, nextId: 2, issues: [{ ...first, priority: 5 }] },
    { version: 1, nextId: 2, issues: [{ ...first, dependsOn: ['I0002'] }] },
    { version: 1, nextId: 2, issues: [{ ...first, dependsOn: [first.id] }] },
    { version: 1, nextId: 3, issues: [first, { ...first, id: 'I0002', status: 'done', dependsOn: [first.id] }] }
  ]) {
    const raw = JSON.stringify(state);
    writeFileSync(store, raw);
    expectError(store, { action: 'add', title: 'Second' }, 'CORRUPT_STORE');
    assert.equal(readFileSync(store, 'utf8'), raw);
  }
});

test('sorts IDs numerically across the four-digit boundary and continues the counter', t => {
  const store = newStore(t);
  mkdirSync(dirname(store), { recursive: true });
  const later = { ...first, id: 'I10000' };
  const earlier = { ...first, id: 'I9999' };
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10007, issues: [later, earlier] }));
  expectSuccess(store, { action: 'list' }, [earlier, later].map(row => ({ ...row, blocked: false })));
  expectSuccess(store, { action: 'add', title: first.title }, { ...first, id: 'I10007' });
});

test('each mutation replaces the store while an open reader retains the old bytes', t => {
  const store = newStore(t);
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const second = { ...first, id: 'I0002', title: 'Second' };
  for (const [request, result] of [
    [{ action: 'add', title: 'Second' }, second],
    [{ action: 'update', id: second.id, changes: { priority: 'low' } }, { ...second, priority: 'low' }],
    [{ action: 'delete', id: first.id }, { deleted: first.id }],
    [{ action: 'import', data: { version: 1, nextId: 9, issues: [first] } }, { imported: 1 }]
  ]) {
    const oldBytes = readFileSync(store);
    const reader = openSync(store, 'r');
    try {
      expectSuccess(store, request, result);
      assert.deepEqual(readFileSync(reader), oldBytes);
      assert.notDeepEqual(readFileSync(store), oldBytes);
    } finally {
      closeSync(reader);
    }
  }
});

test('readers observe only whole snapshots while CLI processes alternate versions', async t => {
  const store = newStore(t);
  const changed = { ...first, title: 'Changed title', priority: 'high', status: 'done' };
  expectSuccess(store, { action: 'add', title: first.title }, first);
  const samples = [];
  const timer = setInterval(() => {
    try {
      samples.push(readFileSync(store, 'utf8'));
    } catch (error) {
      samples.push(error.code);
    }
  }, 2);
  try {
    for (let i = 0; i < 8; i++) {
      const { id, ...changes } = i % 2 === 0 ? changed : first;
      assert.deepEqual(await invokeAsync(store, { action: 'update', id, changes }), { id, ...changes });
    }
  } finally {
    clearInterval(timer);
  }
  assert.ok(samples.length > 0);
  const seen = new Set();
  for (const sample of samples) {
    const state = JSON.parse(sample);
    const expected = state.issues[0].title === first.title ? first : changed;
    assert.deepEqual(state, { version: 1, nextId: 2, issues: [expected] });
    seen.add(expected.title);
  }
  assert.equal(seen.size, 2);
});

test('simultaneous adds preserve every successful write and allocate distinct IDs', async t => {
  const store = newStore(t);
  const titles = Array.from({ length: 16 }, (_, i) => 'Concurrent issue ' + i);
  const responses = await Promise.allSettled(titles.map(title => invokeAsync(store, { action: 'add', title })));
  const issues = responses.map((response, i) => {
    if (response.status === 'rejected') throw response.reason;
    assert.equal(response.value.title, titles[i]);
    return response.value;
  }).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(issues.map(issue => issue.id), titles.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  expectSuccess(store, { action: 'list' }, issues.map(issue => ({ ...issue, blocked: false })));
  assert.equal(JSON.parse(readFileSync(store)).nextId, 17);
});
