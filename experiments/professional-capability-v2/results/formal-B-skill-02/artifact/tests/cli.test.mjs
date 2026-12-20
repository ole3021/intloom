import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { failure, newStore, success } from './support.mjs';

test('a missing store is empty and malformed requests get a JSON error', t => {
  const store = newStore(t);
  success(store, { action: 'list' }, []);
  failure(store, '{"action":', 'INVALID_INPUT');
});

test('create, update, list, delete and allocate again across process restarts', t => {
  const store = newStore(t);
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] };
  success(store, { action: 'add', title: '  Write parser  ' }, issue);
  const updated = { ...issue, priority: 'high' };
  success(store, { action: 'update', id: issue.id, changes: { priority: 'high' } }, updated);
  success(store, { action: 'list', query: 'PARS', priority: 'high' }, [{ ...updated, blocked: false }]);
  success(store, { action: 'delete', id: issue.id }, { deleted: issue.id });
  success(store, { action: 'add', title: 'Review' }, { ...issue, id: 'I0002', title: 'Review' });
});

test('import restores the counter and protects completed dependencies from reopening', t => {
  const store = newStore(t);
  const base = { id: 'I0002', title: 'Parser', status: 'done', priority: 'normal', dependsOn: [] };
  const dependent = { ...base, id: 'I0003', title: 'Integration', dependsOn: [base.id] };
  const data = { version: 1, nextId: 9, issues: [base, dependent] };
  success(store, { action: 'import', data }, { imported: 2 });
  const bytes = readFileSync(store);
  failure(store, { action: 'update', id: base.id, changes: { status: 'open' } }, 'BLOCKED');
  assert.deepEqual(readFileSync(store), bytes);
  success(store, { action: 'export' }, data);
  success(store, { action: 'add', title: 'Next' }, {
    id: 'I0009', title: 'Next', status: 'open', priority: 'normal', dependsOn: []
  });
});

test('invalid import preserves existing bytes and corrupt JSON survives an attempted mutation', t => {
  const store = newStore(t);
  const issue = { id: 'I0001', title: 'Keep', status: 'open', priority: 'normal', dependsOn: [] };
  success(store, { action: 'add', title: issue.title }, issue);
  const bytes = readFileSync(store);
  const candidate = { version: 1, nextId: 7, issues: [{ ...issue, title: 'Replace' }, issue] };
  failure(store, { action: 'import', data: candidate }, 'INVALID_INPUT');
  assert.deepEqual(readFileSync(store), bytes);

  writeFileSync(store, '{"incomplete":');
  failure(store, { action: 'add', title: 'Attempt' }, 'CORRUPT_STORE');
  assert.equal(readFileSync(store, 'utf8'), '{"incomplete":');
});
