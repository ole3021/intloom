import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { expectError, expectSuccess, makeFixture } from './helpers.mjs';

test('a missing store lists as empty and exports its initial counter', (t) => {
  const store = join(makeFixture(t), 'missing parent', 'store.json');
  expectSuccess(store, { action: 'list' }, []);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 1, issues: [] });
});

test('add persists defaults, list computes blocked, and deletion preserves the counter', (t) => {
  const store = join(makeFixture(t), 'new parent', 'store.json');
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  expectSuccess(store, { action: 'add', title: '  Write parser  ' }, issue);
  assert.doesNotThrow(() => JSON.parse(readFileSync(store, 'utf8')));
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [issue] });
  expectSuccess(store, { action: 'list' }, [{ ...issue, blocked: false }]);
  expectSuccess(store, { action: 'delete', id: issue.id }, { deleted: issue.id });
  expectSuccess(store, { action: 'add', title: 'Next' }, { ...issue, id: 'I0002', title: 'Next' });
});

test('malformed requests and rejected imports preserve existing data', (t) => {
  const store = join(makeFixture(t), 'store.json');
  const issue = { id: 'I0001', title: 'Keep', status: 'open', priority: 'high', dependsOn: [] };
  expectSuccess(store, { action: 'add', title: 'Keep', priority: 'high' }, issue);
  const before = readFileSync(store);
  expectError(store, '{"action":', 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), before);
  const validRow = { ...issue, id: 'I0002', title: 'Replacement' };
  const invalidRow = { ...issue, id: 'I0003', priority: 'urgent' };
  const data = { version: 1, nextId: 4, issues: [validRow, invalidRow] };
  expectError(store, { action: 'import', data }, 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), before);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [issue] });
});

test('a mutation against corrupt JSON reports CORRUPT_STORE and preserves the file', (t) => {
  const store = join(makeFixture(t), 'store.json');
  writeFileSync(store, '{"version":');
  expectError(store, { action: 'add', title: 'Attempt' }, 'CORRUPT_STORE');
  assert.equal(readFileSync(store, 'utf8'), '{"version":');
});
