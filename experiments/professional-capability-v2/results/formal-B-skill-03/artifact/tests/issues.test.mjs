import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { expectError, expectSuccess, makeFixture, runArgs } from './helpers.mjs';

const first = { id: 'I0001', title: 'First', status: 'open', priority: 'normal', dependsOn: [] };

test('missing or ambiguous CLI arguments fail before creating a store', t => {
  const store = join(makeFixture(t), 'store.json');
  const request = JSON.stringify({ action: 'add', title: 'Attempt' });
  for (const args of [[], ['--store', store], ['--request', request],
    ['--store', store, '--request', request, '--request', request],
    ['--store', store, '--request', request, '--unknown']]) {
    const { status, body } = runArgs(args);
    assert.equal(status, 1);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'INVALID_INPUT');
    assert.ok(body.error.message);
  }
  assert.equal(existsSync(store), false);
});

test('requests return one JSON envelope and invalid requests leave a missing store absent', t => {
  const store = join(makeFixture(t), 'new parent', 'ledger file.json');
  for (const request of ['{', 'null', '[]', 'true', '{}', { action: 'other' },
    { action: 'list', query: 1 }, { action: 'add', metadata: 'hello', title: 'Test', priority: 42 }]) {
    expectError(store, request, 'INVALID_INPUT');
  }
  expectSuccess(store, { action: 'list' }, []);
  assert.equal(existsSync(store), false);
  expectSuccess(store, { action: 'add', title: ' First ', metadata: 'hello' }, first);
});

test('add and update trim titles and accept one to 120 Unicode code points', t => {
  const store = join(makeFixture(t), 'store.json');
  const long = '🙂'.repeat(120);
  expectSuccess(store, { action: 'add', title: '  X\t' }, { ...first, title: 'X' });
  expectSuccess(store, { action: 'add', title: ' ' + long }, { ...first, id: 'I0002', title: long });
  for (const title of [long, 'Y']) {
    expectSuccess(store, { action: 'update', id: first.id, changes: { title: ' ' + title + ' ' } },
      { ...first, title });
  }
  const before = readFileSync(store);
  expectError(store, { action: 'add' }, 'INVALID_INPUT');
  for (const title of [' \t\n', 10, null, 'x'.repeat(121)]) {
    expectError(store, { action: 'add', title }, 'INVALID_INPUT');
    expectError(store, { action: 'update', id: first.id, changes: { title } }, 'INVALID_INPUT');
  }
  assert.deepEqual(readFileSync(store), before);
});

test('add and update accept all statuses and priorities and reject invalid known fields', t => {
  const store = join(makeFixture(t), 'store.json');
  const fields = [
    { status: 'done', priority: 'low' },
    { status: 'in_progress', priority: 'high' },
    { status: 'open', priority: 'normal' },
  ];
  for (const [index, values] of fields.entries()) {
    expectSuccess(store, { action: 'add', title: first.title, ...values },
      { ...first, id: 'I000' + (index + 1), ...values });
    expectSuccess(store, { action: 'update', id: first.id, changes: values }, { ...first, ...values });
  }
  const before = readFileSync(store);
  for (const values of [{ status: 'closed' }, { status: null }, { priority: 'urgent' }, { priority: null },
    { dependsOn: 'I0001' }, { dependsOn: ['I0001', 'I0001'] }]) {
    expectError(store, { action: 'add', title: 'Valid title', ...values }, 'INVALID_INPUT');
    expectError(store, { action: 'update', id: first.id, changes: { title: 'Valid edit', ...values } },
      'INVALID_INPUT');
  }
  assert.deepEqual(readFileSync(store), before);
});

test('partial updates preserve the other fields and reject invalid targets or changes atomically', t => {
  const store = join(makeFixture(t), 'store.json');
  const original = { ...first, priority: 'high', status: 'in_progress' };
  expectSuccess(store, { action: 'add', title: first.title, status: original.status, priority: original.priority },
    original);
  const edited = { ...original, title: 'Renamed' };
  expectSuccess(store, { action: 'update', id: first.id, changes: { title: '  Renamed  ' } }, edited);
  const changes = { status: 'done', priority: 'low', dependsOn: [] };
  expectSuccess(store, { action: 'update', id: first.id, changes }, { ...edited, ...changes });
  expectSuccess(store, { action: 'list' }, [{ ...edited, ...changes, blocked: false }]);
  const before = readFileSync(store);
  for (const changes of ['rename', null, [], { id: 'I0002' }]) {
    expectError(store, { action: 'update', id: first.id, changes }, 'INVALID_INPUT');
  }
  for (const id of [null, 1, 'I1', 'I0000', 'I00001']) {
    expectError(store, { action: 'update', id, changes: {} }, 'INVALID_INPUT');
    expectError(store, { action: 'delete', id }, 'INVALID_INPUT');
  }
  assert.deepEqual(readFileSync(store), before);
});

test('deleted targets return NOT_FOUND and IDs advance even after deleting every issue', t => {
  const store = join(makeFixture(t), 'store.json');
  const add = (id) => expectSuccess(store, { action: 'add', title: first.title }, { ...first, id });
  const remove = (id) => expectSuccess(store, { action: 'delete', id }, { deleted: id });
  add('I0001');
  add('I0002');
  remove('I0002');
  expectSuccess(store, { action: 'list' }, [{ ...first, blocked: false }]);
  const before = readFileSync(store);
  expectError(store, { action: 'delete', id: 'I0002' }, 'NOT_FOUND');
  expectError(store, { action: 'update', id: 'I0002', changes: { status: 'done' } }, 'NOT_FOUND');
  assert.deepEqual(readFileSync(store), before);
  add('I0003');
  remove('I0003');
  remove('I0001');
  expectSuccess(store, { action: 'list' }, []);
  add('I0004');
});

test('list combines exact status and priority with a case-insensitive title substring', t => {
  const store = join(makeFixture(t), 'store.json');
  const rows = [
    { ...first, title: 'Old Parser', priority: 'high' },
    { ...first, id: 'I0002', title: 'New parser', status: 'done', priority: 'high' },
    { ...first, id: 'I0003', title: 'Parser CLI' },
    { ...first, id: 'I0004', title: 'CLI only', priority: 'high' },
  ];
  for (const { id, ...fields } of rows) expectSuccess(store, { action: 'add', ...fields }, { id, ...fields });
  function check(filters, indexes) {
    expectSuccess(store, { action: 'list', ...filters },
      indexes.map(i => ({ ...rows[i], blocked: false })));
  }
  check({}, [0, 1, 2, 3]);
  check({ status: 'open' }, [0, 2, 3]);
  check({ priority: 'high' }, [0, 1, 3]);
  check({ query: 'aRs' }, [0, 1, 2]);
  check({ status: 'open', priority: 'high', query: 'aRs' }, [0]);
  check({ query: '' }, [0, 1, 2, 3]);
  check({ priority: 'low' }, []);
  for (const filter of [{ status: 'all' }, { priority: 'any' }, { priority: null }, { query: null }]) {
    expectError(store, { action: 'list', ...filter }, 'INVALID_INPUT');
  }
});

test('IDs expand past four digits and sort in numeric order', t => {
  const store = join(makeFixture(t), 'store.json');
  const last = { ...first, id: 'I9999' };
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10000, issues: [last, first] }));
  const next = { ...first, id: 'I10000' };
  expectSuccess(store, { action: 'add', title: first.title }, next);
  expectSuccess(store, { action: 'list' }, [first, last, next].map(issue => ({ ...issue, blocked: false })));
});

test('query matches literal substrings across Unicode case variants', t => {
  const store = join(makeFixture(t), 'store.json');
  const issue = { ...first, title: 'ΟΔΟΣ (build+v1.0)' };
  expectSuccess(store, { action: 'add', title: issue.title }, issue);
  for (const query of ['Σ', 'σ', 'ς', '(BUILD+v1.0)']) {
    expectSuccess(store, { action: 'list', query }, [{ ...issue, blocked: false }]);
  }
  for (const query of ['.*', 'build+v1x0', '['.repeat(4096)]) {
    expectSuccess(store, { action: 'list', query }, []);
  }
});
