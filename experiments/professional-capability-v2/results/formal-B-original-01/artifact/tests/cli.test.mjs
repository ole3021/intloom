import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { expectError, expectSuccess, newStore } from './helpers.mjs';

test('list treats a missing store as empty', (t) => {
  const store = newStore(t);
  assert.equal(existsSync(store), false);
  expectSuccess(store, { action: 'list' }, []);
  assert.equal(existsSync(store), false);
});

test('add creates a JSON store and a fresh list reads the normalized issue', (t) => {
  const store = newStore(t);
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  expectSuccess(store, { action: 'add', title: '  Write parser  ' }, issue);
  JSON.parse(readFileSync(store, 'utf8'));
  expectSuccess(store, { action: 'list' }, [{ ...issue, blocked: false }]);
});

test('malformed request JSON produces a machine-readable INVALID_INPUT error', (t) => {
  expectError(newStore(t), '{"action":', 'INVALID_INPUT');
});

test('a late invalid issue in an import preserves the prior issues and ID counter', (t) => {
  const store = newStore(t);
  const original = { id: 'I0001', title: 'Keep me', status: 'open', priority: 'normal', dependsOn: [] };
  expectSuccess(store, { action: 'add', title: original.title }, original);

  const first = { ...original, id: 'I0010', title: 'Replacement' };
  const second = { ...original, id: 'I0011', dependsOn: [first.id, first.id] };
  const data = { version: 1, nextId: 20, issues: [first, second] };
  expectError(store, { action: 'import', data }, 'INVALID_INPUT');
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [original] });
});
