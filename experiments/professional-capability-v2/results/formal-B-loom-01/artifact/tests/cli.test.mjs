import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { expectError, expectSuccess, freshStore } from './cli-helpers.mjs';

test('list and export see an empty database at a missing path', (t) => {
  const store = freshStore(t);
  expectSuccess(store, { action: 'list' }, []);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 1, issues: [] });
});

test('separate processes create, edit, list and delete an issue without reusing its ID', (t) => {
  const store = freshStore(t);
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  expectSuccess(store, { action: 'add', title: '  Write parser  ' }, issue);
  JSON.parse(readFileSync(store, 'utf8'));
  const updated = { ...issue, priority: 'high' };
  expectSuccess(store, { action: 'update', id: issue.id, changes: { priority: 'high' } }, updated);
  expectSuccess(store, { action: 'list' }, [{ ...updated, blocked: false }]);
  expectSuccess(store, { action: 'delete', id: issue.id }, { deleted: issue.id });
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [] });
  expectSuccess(store, { action: 'add', title: issue.title }, { ...issue, id: 'I0002' });
});

test('malformed request JSON produces an INVALID_INPUT envelope', (t) => {
  expectError(freshStore(t), '{"action":', 'INVALID_INPUT');
});

test('an invalid import preserves existing store bytes and counter', (t) => {
  const store = freshStore(t);
  const issue = { id: 'I0001', title: 'Keep me', status: 'open', priority: 'normal', dependsOn: [] };
  expectSuccess(store, { action: 'add', title: issue.title }, issue);
  const before = readFileSync(store);
  const replacement = { ...issue, id: 'I0005', title: 'Replacement' };
  const invalid = { ...replacement, id: 'I0006', status: 'unknown' };
  const data = { version: 1, nextId: 10, issues: [replacement, invalid] };
  expectError(store, { action: 'import', data }, 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), before);
  expectSuccess(store, { action: 'export' }, { version: 1, nextId: 2, issues: [issue] });
});

test('a completed dependent prevents reopening its prerequisite', (t) => {
  const store = freshStore(t);
  const first = { id: 'I0001', title: 'Write parser', status: 'done', priority: 'normal', dependsOn: [] };
  const second = { ...first, id: 'I0002', title: 'Ship parser', dependsOn: [first.id] };
  const data = { version: 1, nextId: 3, issues: [first, second] };
  expectSuccess(store, { action: 'import', data }, { imported: 2 });
  const reopen = { action: 'update', id: first.id, changes: { status: 'open' } };
  expectError(store, reopen, 'BLOCKED');
  expectSuccess(store, { action: 'export' }, data);
  expectSuccess(store, { ...reopen, id: second.id }, { ...second, status: 'open' });
  expectSuccess(store, reopen, { ...first, status: 'open' });
  expectSuccess(store, { action: 'list', query: 'sHiP' }, [{ ...second, status: 'open', blocked: true }]);
});

test('a mutation reports CORRUPT_STORE and preserves invalid JSON', (t) => {
  const store = freshStore(t);
  mkdirSync(dirname(store), { recursive: true });
  writeFileSync(store, '{"issues":');
  expectError(store, { action: 'add', title: 'Example' }, 'CORRUPT_STORE');
  assert.equal(readFileSync(store, 'utf8'), '{"issues":');
});
