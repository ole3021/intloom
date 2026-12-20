import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, linkSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { newStore, rejected, success } from './cli-helpers.mjs';

test('missing stores read as empty and persist independently on first write', t => {
  const store = newStore(t);
  const other = newStore(t);
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.equal(existsSync(dirname(store)), false);
  const first = success(store, { action: 'add', title: '  Cut release  ' });
  assert.deepEqual(first, {
    id: 'I0001', title: 'Cut release', status: 'open', priority: 'normal', dependsOn: []
  });
  assert.deepEqual(JSON.parse(readFileSync(store, 'utf8')), { version: 1, nextId: 2, issues: [first] });
  assert.deepEqual(success(store, { action: 'list' }), [{ ...first, blocked: false }]);
  assert.deepEqual(success(other, { action: 'list' }), []);
});

test('all three mutations replace the file and leave hard links to the old snapshot intact', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Original' });
  for (const request of [
    { action: 'add', title: 'New issue' },
    { action: 'update', id: first.id, changes: { priority: 'high' } },
    { action: 'delete', id: first.id }
  ]) {
    const bytes = readFileSync(store);
    const link = store + '.previous';
    linkSync(store, link);
    success(store, request);
    assert.deepEqual(readFileSync(link), bytes);
    assert.notDeepEqual(readFileSync(store), bytes);
    unlinkSync(link);
  }
});

test('concurrent adds preserve every successful issue and allocate each ID once', async t => {
  const store = newStore(t);
  const run = promisify(execFile);
  const requests = Array.from({ length: 16 }, (_, index) => ({ action: 'add', title: 'Task ' + index }));
  const outcomes = await Promise.allSettled(requests.map(request =>
    run(process.execPath, ['src/cli.mjs', '--store', store, '--request', JSON.stringify(request)], {
      cwd: new URL('../', import.meta.url), timeout: 10000
    })
  ));
  const issues = outcomes.map((outcome, index) => {
    assert.equal(outcome.status, 'fulfilled', outcome.reason?.message);
    const reply = JSON.parse(outcome.value.stdout);
    assert.equal(reply.ok, true);
    assert.equal(reply.data.title, requests[index].title);
    return reply.data;
  }).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(issues.map(issue => issue.id), requests.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  assert.deepEqual(success(store, { action: 'list' }), issues.map(issue => ({ ...issue, blocked: false })));
});

test('malformed requests, invalid known fields and missing targets leave the file byte-for-byte intact', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Original', extra: true });
  const before = readFileSync(store);
  for (const request of [
    '{"action":', null, [], {}, { action: 3 }, { action: 'unknown' },
    { action: 'update', id: first.id }, { action: 'update', id: first.id, changes: [] },
    { action: 'update', id: first.id, changes: null },
    { action: 'update', id: first.id, changes: { id: 'I9999' } },
    { action: 'delete' }, { action: 'delete', id: 1 },
    { action: 'list', status: null }, { action: 'list', status: 'to_do' },
    { action: 'list', priority: 'urgent', extra: 1 }, { action: 'list', query: false }
  ]) {
    rejected(store, request, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  for (const request of [
    { action: 'update', id: 'I0042', changes: {} }, { action: 'delete', id: 'I0042' },
    { action: 'add', title: 'Missing prerequisite', dependsOn: ['I0042'] },
    { action: 'update', id: first.id, changes: { dependsOn: ['I0042'] } }
  ]) {
    rejected(store, request, 'NOT_FOUND');
    assert.deepEqual(readFileSync(store), before);
  }
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I0002');
});

test('add and update enforce field types, title boundaries, enums and distinct dependency IDs', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: '  A  ', status: 'done' });
  assert.equal(first.title, 'A');
  const title = '📦'.repeat(120);
  const second = success(store, { action: 'add', title: title + ' ', priority: 'low', dependsOn: [first.id] });
  assert.equal(second.title, title);
  for (const boundary of ['Z', title]) {
    const updated = success(store, { action: 'update', id: second.id, changes: { title: ' ' + boundary + ' ' } });
    assert.equal(updated.title, boundary);
  }
  const before = readFileSync(store);
  for (const fields of [
    { title: null }, { title: '' }, { title: ' \t\n' }, { title: title + 'Z' },
    { status: 'OPEN' }, { status: null }, { priority: 'urgent' }, { priority: false },
    { dependsOn: null }, { dependsOn: first.id }, { dependsOn: [1] },
    { dependsOn: ['I1'] }, { dependsOn: ['I0000'] }, { dependsOn: [first.id, first.id] }
  ]) {
    rejected(store, { action: 'add', title: 'Task', ...fields }, 'INVALID_INPUT');
    rejected(store, { action: 'update', id: second.id, changes: fields }, 'INVALID_INPUT');
    assert.deepEqual(readFileSync(store), before);
  }
  rejected(store, { action: 'add' }, 'INVALID_INPUT');
  rejected(store, { action: 'add', title: 'Self', dependsOn: ['I0003'] }, 'DEPENDENCY_CYCLE');
  rejected(store, { action: 'update', id: second.id, changes: { dependsOn: [second.id] } }, 'DEPENDENCY_CYCLE');
  assert.deepEqual(readFileSync(store), before);
});

test('edits preserve omitted fields and IDs, and referenced issues survive rejected deletion', t => {
  const store = newStore(t);
  const first = success(store, { action: 'add', title: 'Build' });
  const second = success(store, { action: 'add', title: 'Ship' });
  const changes = { title: ' Ship packages ', status: 'in_progress', priority: 'high', dependsOn: [first.id] };
  const updated = { ...second, ...changes, title: 'Ship packages' };
  assert.deepEqual(success(store, { action: 'update', id: second.id, changes }), updated);
  rejected(store, { action: 'delete', id: first.id }, 'REFERENCED');
  assert.deepEqual(success(store, { action: 'list' }), [
    { ...first, blocked: false }, { ...updated, blocked: true }
  ]);
  assert.deepEqual(success(store, { action: 'update', id: second.id, changes: { dependsOn: [] } }),
    { ...updated, dependsOn: [] });
  for (const { id } of [second, first]) {
    assert.deepEqual(success(store, { action: 'delete', id }), { deleted: id });
    rejected(store, { action: 'delete', id }, 'NOT_FOUND');
  }
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.equal(success(store, { action: 'add', title: 'Another release' }).id, 'I0003');
});

test('each optional filter narrows the same ordered list, including in combination', t => {
  const store = newStore(t);
  const rows = [
    { title: 'Parser docs', priority: 'high' },
    { title: 'REPARSE manifests', status: 'in_progress', priority: 'high' },
    { title: 'Parse JSON', priority: 'low' },
    { title: 'Publish', priority: 'high' },
    { title: 'Rerun parser', priority: 'high' }
  ].map(fields => success(store, { action: 'add', ...fields }));
  for (const [filters, indexes] of [
    [{}, [0, 1, 2, 3, 4]],
    [{ status: 'open' }, [0, 2, 3, 4]],
    [{ priority: 'high' }, [0, 1, 3, 4]],
    [{ query: 'aRsE' }, [0, 1, 2, 4]],
    [{ status: 'open', priority: 'high', query: 'aRsE' }, [0, 4]],
    [{ status: 'in_progress', priority: 'low', query: 'aRsE' }, []]
  ]) {
    assert.deepEqual(success(store, { action: 'list', ...filters }),
      indexes.map(i => ({ ...rows[i], blocked: false })));
  }
});

test('listing uses numeric ID order when the counter grows beyond four digits', t => {
  const store = newStore(t);
  const base = success(store, { action: 'add', title: 'Template' });
  const issues = ['I10000', 'I9999'].map(id => ({ ...base, id }));
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10001, issues }));
  assert.deepEqual(success(store, { action: 'list' }).map(row => row.id), ['I9999', 'I10000']);
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I10001');
});

test('read and write requests preserve truncated and structurally invalid stores', t => {
  const store = newStore(t);
  const issue = success(store, { action: 'add', title: 'Keep' });
  const badEncoding = Buffer.from(JSON.stringify({ version: 1, nextId: 2, issues: [issue] }));
  badEncoding[badEncoding.indexOf('Keep')] = 0xff;
  for (const raw of ['', '{"version":', 'null', '{}', badEncoding,
    JSON.stringify({ version: 1, nextId: 1, issues: [issue] })]) {
    const bytes = Buffer.from(raw);
    writeFileSync(store, bytes);
    for (const request of [
      { action: 'list' }, { action: 'add', title: 'New' },
      { action: 'update', id: issue.id, changes: { priority: 'low' } }, { action: 'delete', id: issue.id }
    ]) {
      rejected(store, request, 'CORRUPT_STORE');
      assert.deepEqual(readFileSync(store), bytes);
    }
  }
});
