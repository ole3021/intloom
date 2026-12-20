import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fixture, invoke } from './cli-helpers.mjs';

test('add and update accept trimmed boundary titles and every status and priority', (t) => {
  const store = join(fixture(t), 'issues.json');
  const titles = ['a', 'b'.repeat(120), '🌲'.repeat(120)];
  const statuses = ['open', 'in_progress', 'done'];
  const priorities = ['high', 'normal', 'low'];
  for (let i = 0; i < titles.length; i++) {
    const fields = { title: titles[i], status: statuses[i], priority: priorities[i], dependsOn: [] };
    const issue = invoke(store, { action: 'add', ...fields, title: '  ' + fields.title + ' ', extra: 7 });
    assert.deepEqual(issue, { id: 'I000' + (i + 1), ...fields });
    const next = (i + 1) % titles.length;
    const changes = { title: titles[next], status: statuses[next], priority: priorities[next], dependsOn: [] };
    assert.deepEqual(invoke(store, {
      action: 'update', id: issue.id, changes: { ...changes, title: ' ' + changes.title + '\n', extra: true }
    }), { id: issue.id, ...changes });
  }
});

test('invalid fields on add and update preserve exact bytes and the next ID', (t) => {
  const store = join(fixture(t), 'issues.json');
  const seed = invoke(store, { action: 'add', title: 'Keep' });
  const before = readFileSync(store);
  const reject = (request, code) => {
    invoke(store, request, code);
    assert.deepEqual(readFileSync(store), before);
  };
  reject({ action: 'add' }, 'INVALID_INPUT');
  for (const [field, badValues] of [
    ['title', [null, 12, '  ', 'x'.repeat(121)]],
    ['status', [null, 1, 'closed']],
    ['priority', [null, [], 'urgent']],
    ['dependsOn', [null, 'I0001', [1], ['I1'], ['I0001', 'I0001']]]
  ]) {
    for (const value of badValues) {
      const changes = { extra: true, [field]: value };
      reject({ action: 'add', title: 'Valid', ...changes }, 'INVALID_INPUT');
      reject({ action: 'update', id: seed.id, changes }, 'INVALID_INPUT');
    }
  }
  for (const changes of [null, [], 'text', 42, undefined]) {
    reject({ action: 'update', id: seed.id, changes }, 'INVALID_INPUT');
  }
  assert.deepEqual(invoke(store, { action: 'list' }), [{ ...seed, blocked: false }]);
  assert.equal(invoke(store, { action: 'add', title: 'Next' }).id, 'I0002');
});

test('malformed requests and invalid or absent targets produce structured errors', (t) => {
  const store = join(fixture(t), 'issues.json');
  invoke(store, { action: 'add', title: 'Keep' });
  const before = readFileSync(store);
  for (const request of ['{"action":', 'null', '0', '[]', {}, { action: null }, { action: 'other' }]) {
    invoke(store, request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  for (const action of ['update', 'delete']) {
    for (const id of [undefined, null, 1, 'I1', 'I0000', 'I00001']) {
      invoke(store, { action, id, changes: {} }, 'INVALID_INPUT');
      assert.deepEqual(readFileSync(store), before);
    }
    invoke(store, { action, id: 'I0042', changes: { title: 'Missing' } }, 'NOT_FOUND');
    assert.deepEqual(readFileSync(store), before);
  }
});

test('reads and mutations preserve corrupt JSON, invalid records and inconsistent graphs', (t) => {
  const store = join(fixture(t), 'issues.json');
  const issue = invoke(store, { action: 'add', title: 'Valid' });
  const valid = { version: 1, nextId: 2, issues: [issue] };
  for (const content of [
    '{"version":', 'null', '[]', JSON.stringify({ ...valid, nextId: 1 }),
    JSON.stringify({ ...valid, issues: [issue, issue] }), JSON.stringify({ ...valid, issues: [{ id: issue.id }] }),
    JSON.stringify({ ...valid, issues: [{ ...issue, dependsOn: ['I0042'] }] }),
    JSON.stringify({ ...valid, issues: [{ ...issue, dependsOn: [issue.id] }] }),
    JSON.stringify({ ...valid, nextId: 3, issues: [issue, { ...issue, id: 'I0002', status: 'done', dependsOn: [issue.id] }] })
  ]) {
    writeFileSync(store, content);
    for (const request of [
      { action: 'list' }, { action: 'export' }, { action: 'import', data: valid }, { action: 'add', title: 'New' },
      { action: 'update', id: issue.id, changes: { priority: 'high' } }, { action: 'delete', id: issue.id }
    ]) {
      invoke(store, request, 'CORRUPT_STORE');
      assert.equal(readFileSync(store, 'utf8'), content);
    }
  }
});
