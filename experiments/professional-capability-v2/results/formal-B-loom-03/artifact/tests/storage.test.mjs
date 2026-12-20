import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { cli, expectError, freshStore, success } from './helpers.mjs';

test('reads and rejected first adds leave the store absent', t => {
  const store = freshStore(t);
  assert.deepEqual(success(store, { action: 'list' }), []);
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 1, issues: [] });
  assert.equal(existsSync(dirname(store)), false);
  expectError(store, { action: 'add', title: '' }, 'INVALID_INPUT');
  assert.equal(existsSync(store), false);
  assert.equal(success(store, { action: 'add', title: 'First' }).id, 'I0001');
});

test('a 255-byte store filename supports writes and restart', t => {
  const store = join(dirname(freshStore(t)), 'x'.repeat(250) + '.json');
  const issue = success(store, { action: 'add', title: 'First' });
  assert.equal(issue.id, 'I0001');
  assert.deepEqual(success(store, { action: 'export' }), { version: 1, nextId: 2, issues: [issue] });
});

test('mutations work in directories beyond SQLite’s pathname limit', t => {
  const directory = join(dirname(freshStore(t)), ...Array(5).fill('nested'.repeat(16)));
  const store = join(directory, 'issues.json');
  const snapshot = { version: 1, nextId: 40, issues: [] };
  assert.deepEqual(success(store, { action: 'import', data: snapshot }), { imported: 0 });
  assert.equal(success(store, { action: 'add', title: 'Nested' }).id, 'I0040');
  assert.deepEqual(success(store, { action: 'delete', id: 'I0040' }), { deleted: 'I0040' });
  assert.deepEqual(success(store, { action: 'export' }), { ...snapshot, nextId: 41 });
});

test('add, update, delete and import each atomically replace the JSON file', t => {
  const store = freshStore(t);
  const first = success(store, { action: 'add', title: 'Original' });
  const second = { ...first, id: 'I0002', title: 'Second' };
  const changed = { ...first, priority: 'high' };
  const imported = { version: 1, nextId: 21, issues: [second] };
  for (const [request, issues, nextId] of [
    [{ action: 'add', title: 'Second' }, [first, second], 3],
    [{ action: 'update', id: first.id, changes: { priority: 'high' } }, [changed, second], 3],
    [{ action: 'delete', id: second.id }, [changed], 3],
    [{ action: 'import', data: imported }, imported.issues, imported.nextId],
  ]) {
    const old = readFileSync(store);
    const fd = openSync(store, 'r');
    try {
      success(store, request);
      assert.deepEqual(readFileSync(fd), old);
      assert.deepEqual(JSON.parse(readFileSync(store, 'utf8')), { version: 1, nextId, issues });
    } finally {
      closeSync(fd);
    }
  }
  assert.ok(readdirSync(dirname(store)).every(name => !name.endsWith('.tmp')));
});

test('all six actions preserve corrupt JSON, invalid fields and invalid stored graphs', t => {
  const store = freshStore(t);
  mkdirSync(dirname(store), { recursive: true });
  const invalidUtf8 = Buffer.from('{"version":1,"nextId":2,"issues":[{"id":"I0001","title":"?","status":"open","priority":"normal","dependsOn":[]}]}');
  invalidUtf8[invalidUtf8.indexOf('?')] = 0xff;
  const issue = { id: 'I0001', title: 'Bad reference', status: 'open', priority: 'low', dependsOn: ['I0002'] };
  for (const contents of [
    Buffer.from('{"nextId":'), Buffer.from('null'), Buffer.from('{"version":1,"nextId":1,"issues":[{}]}'), invalidUtf8,
    Buffer.from(JSON.stringify({ version: 1, nextId: 3, issues: [issue] })),
  ]) {
    writeFileSync(store, contents);
    for (const request of [
      { action: 'list' }, { action: 'add', title: 'New' },
      { action: 'export' }, { action: 'import', data: { version: 1, nextId: 1, issues: [] } },
      { action: 'update', id: 'I0001', changes: { title: 'New' } }, { action: 'delete', id: 'I0001' },
    ]) {
      expectError(store, request, 'CORRUPT_STORE');
      assert.deepEqual(readFileSync(store), contents);
    }
  }
});

test('list sorts a gapped store numerically, including five-digit IDs', t => {
  const store = freshStore(t);
  const base = success(store, { action: 'add', title: 'First' });
  const ids = ['I10010', 'I9999', 'I0001'];
  writeFileSync(store, JSON.stringify({
    version: 1, nextId: 10011, issues: ids.map(id => ({ ...base, id })),
  }));
  assert.deepEqual(success(store, { action: 'list' }),
    ['I0001', 'I9999', 'I10010'].map(id => ({ ...base, id, blocked: false })));
  assert.equal(success(store, { action: 'add', title: 'Next' }).id, 'I10011');
});

test('concurrent adds each receive a distinct ID and all survive restart', async t => {
  const store = freshStore(t);
  const run = promisify(execFile);
  const requests = Array.from({ length: 16 }, (_, i) => ({ action: 'add', title: 'Issue ' + i }));
  const responses = await Promise.all(requests.map(request =>
    run(process.execPath, [cli, '--store', store, '--request', JSON.stringify(request)], { timeout: 15_000 })));
  const listed = success(store, { action: 'list' });
  assert.deepEqual(listed.map(issue => issue.id), requests.map((_, i) => 'I' + String(i + 1).padStart(4, '0')));
  for (const [i, { stdout }] of responses.entries()) {
    const response = JSON.parse(stdout);
    assert.equal(response.ok, true);
    assert.equal(response.data.title, requests[i].title);
    assert.deepEqual(listed.find(issue => issue.id === response.data.id), { ...response.data, blocked: false });
  }
  assert.equal(success(store, { action: 'add', title: 'After burst' }).id, 'I0017');
});
