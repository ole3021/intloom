import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { expectError, freshStore, invoke } from './helpers.mjs';

test('list on a missing store returns an empty array', (t) => {
  assert.deepEqual(invoke(freshStore(t), { action: 'list' }), { ok: true, data: [] });
});

test('add creates nested storage and a fresh list reads the issue', (t) => {
  const store = freshStore(t);
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(invoke(store, { action: 'add', title: '  Write parser  ' }), {
    ok: true,
    data: issue,
  });
  JSON.parse(readFileSync(store, 'utf8'));
  assert.deepEqual(invoke(store, { action: 'list' }), {
    ok: true,
    data: [{ ...issue, blocked: false }],
  });
});

test('malformed request JSON returns an INVALID_INPUT envelope', (t) => {
  expectError(freshStore(t), '{"action":', 'INVALID_INPUT');
});

test('a rejected import preserves the existing store and counter', (t) => {
  const store = freshStore(t);
  const issue = { id: 'I0001', title: 'Original', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(invoke(store, { action: 'add', title: issue.title }), { ok: true, data: issue });
  const before = readFileSync(store);
  const valid = { ...issue, id: 'I0004', title: 'Incoming' };
  const invalid = { ...issue, id: 'I0005', priority: 'urgent' };
  expectError(store, {
    action: 'import',
    data: { version: 1, nextId: 6, issues: [valid, invalid] },
  }, 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), before);
  assert.deepEqual(invoke(store, { action: 'export' }), {
    ok: true,
    data: { version: 1, nextId: 2, issues: [issue] },
  });
});
