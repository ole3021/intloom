import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { client } from './client.mjs';

const fixture = JSON.parse(readFileSync(new URL('../examples/release-plan.json', import.meta.url), 'utf8'));

test('release plan contains at least six tasks and references tasks in the file', () => {
  assert.equal(fixture.version, 1);
  assert.ok(fixture.issues.length >= 6);
  const ids = new Set(fixture.issues.map(issue => issue.id));
  assert.equal(ids.size, fixture.issues.length);
  assert.ok(fixture.issues.some(issue => issue.dependsOn.length > 0));
  for (const issue of fixture.issues) {
    for (const id of issue.dependsOn) assert.ok(ids.has(id), id);
  }
});

test('ready is empty for a missing store and a stored empty snapshot', t => {
  const cli = client(t);
  assert.deepEqual(cli.success({ action: 'ready' }), []);
  assert.deepEqual(cli.success({ action: 'export' }), { version: 1, nextId: 1, issues: [] });
  assert.equal(existsSync(dirname(cli.store)), false);
  const empty = { version: 1, nextId: 12, issues: [] };
  assert.deepEqual(cli.success({ action: 'import', data: empty }), { imported: 0 });
  assert.deepEqual(cli.success({ action: 'ready' }), []);
  assert.deepEqual(cli.success({ action: 'export' }), empty);
  assert.equal(cli.success({ action: 'add', title: 'Start new plan' }).id, 'I0012');
});

test('add, update, filter, delete and allocate across process restarts', t => {
  const cli = client(t);
  assert.deepEqual(cli.success({ action: 'list' }), []);
  const first = { id: 'I0001', title: 'Draft release', status: 'open', priority: 'normal', dependsOn: [] };
  assert.deepEqual(cli.success({ action: 'add', title: ' Draft release ' }), first);
  const second = cli.success({ action: 'add', title: 'Publish release', priority: 'high', dependsOn: [first.id] });
  assert.deepEqual(second, { id: 'I0002', title: 'Publish release', status: 'open', priority: 'high', dependsOn: [first.id] });
  assert.deepEqual(cli.success({ action: 'list' }), [{ ...first, blocked: false }, { ...second, blocked: true }]);
  const filter = { action: 'list', status: 'open', priority: 'high', query: 'LeAs' };
  assert.deepEqual(cli.success(filter), [{ ...second, blocked: true }]);
  assert.deepEqual(cli.success({ ...filter, status: 'done' }), []);
  assert.deepEqual(cli.success({ action: 'update', id: first.id, changes: { status: 'done' } }), { ...first, status: 'done' });
  assert.deepEqual(cli.success(filter), [{ ...second, blocked: false }]);
  assert.deepEqual(cli.success({ action: 'delete', id: second.id }), { deleted: second.id });
  assert.equal(cli.success({ action: 'add', title: 'Archive notes' }).id, 'I0003');
});

test('ready orders list-shaped rows and reflects completion by earlier processes', t => {
  const cli = client(t);
  const shuffled = { ...fixture, issues: [...fixture.issues].reverse() };
  assert.deepEqual(cli.success({ action: 'import', data: shuffled }), { imported: fixture.issues.length });
  const snapshot = cli.success({ action: 'export' });
  const bytes = readFileSync(cli.store);
  const ready = () => cli.success({ action: 'ready' });
  const expectedRows = ids => ids.map(id => ({ ...fixture.issues.find(issue => issue.id === id), blocked: false }));
  const initial = expectedRows(['I0002', 'I0006', 'I0003', 'I0001']);
  assert.deepEqual(ready(), initial);
  assert.deepEqual(ready(), initial);
  assert.deepEqual(readFileSync(cli.store), bytes);
  assert.deepEqual(cli.success({ action: 'export' }), snapshot);
  assert.deepEqual(cli.success({ action: 'list' }), fixture.issues.map(issue =>
    ({ ...issue, blocked: ['I0005', 'I0007'].includes(issue.id) })));
  cli.success({ action: 'update', id: 'I0002', changes: { status: 'done' } });
  assert.deepEqual(ready(), expectedRows(['I0006', 'I0003', 'I0001']));
  cli.success({ action: 'update', id: 'I0003', changes: { status: 'done' } });
  assert.deepEqual(ready(), expectedRows(['I0005', 'I0006', 'I0001']));
  cli.success({ action: 'update', id: 'I0001', changes: { priority: 'high' } });
  assert.deepEqual(ready().map(row => row.id), ['I0001', 'I0005', 'I0006']);
  assert.equal(cli.success({ action: 'add', title: 'Tag release' }).id, 'I0008');
});

test('ready reflects a reopened prerequisite, a removed dependency and an all-done plan', t => {
  const cli = client(t);
  const build = cli.success({ action: 'add', title: 'Build', status: 'done' });
  const ship = cli.success({ action: 'add', title: 'Ship', priority: 'high', dependsOn: [build.id] });
  const ready = () => cli.success({ action: 'ready' });
  assert.deepEqual(ready(), [{ ...ship, blocked: false }]);

  const reopened = cli.success({ action: 'update', id: build.id, changes: { status: 'in_progress' } });
  assert.deepEqual(ready(), [{ ...reopened, blocked: false }]);
  const independent = cli.success({ action: 'update', id: ship.id, changes: { dependsOn: [] } });
  assert.deepEqual(ready(), [{ ...independent, blocked: false }, { ...reopened, blocked: false }]);
  for (const id of [ship.id, build.id]) cli.success({ action: 'update', id, changes: { status: 'done' } });
  assert.deepEqual(ready(), []);
});

test('rejected requests and imports preserve the whole store', t => {
  const cli = client(t);
  cli.success({ action: 'import', data: fixture });
  cli.success({ action: 'update', id: 'I0002', changes: { status: 'done' } });
  const bytes = readFileSync(cli.store);
  const invalidImport = { ...fixture, issues: [...fixture.issues, fixture.issues[0]] };
  const cases = [
    ['{', 'INVALID_INPUT'],
    [{ action: 'unknown' }, 'INVALID_INPUT'],
    [{ action: 'list', priority: 'urgent' }, 'INVALID_INPUT'],
    [{ action: 'update', id: 'I0004', changes: { status: 'open' } }, 'BLOCKED'],
    [{ action: 'update', id: 'I0005', changes: { status: 'done' } }, 'BLOCKED'],
    [{ action: 'delete', id: 'I0004' }, 'REFERENCED'],
    [{ action: 'delete', id: 'I0099' }, 'NOT_FOUND'],
    [{ action: 'add', title: 'Announce', dependsOn: ['I0099'] }, 'NOT_FOUND'],
    [{ action: 'add', title: 'Announce', dependsOn: ['I0004', 'I0004'] }, 'INVALID_INPUT'],
    [{ action: 'update', id: 'I0003', changes: { dependsOn: ['I0005'] } }, 'DEPENDENCY_CYCLE'],
    [{ action: 'import', data: invalidImport }, 'INVALID_INPUT']
  ];
  for (const [input, code] of cases) {
    cli.failure(input, code);
    assert.deepEqual(readFileSync(cli.store), bytes);
  }
});

test('corrupt stores survive export, ready and valid mutation attempts', t => {
  const cli = client(t);
  mkdirSync(dirname(cli.store), { recursive: true });
  const cycle = { ...fixture.issues[0], dependsOn: [fixture.issues[0].id] };
  for (const contents of ['{"unfinished":', JSON.stringify({ ...fixture, issues: [cycle] })]) {
    writeFileSync(cli.store, contents);
    for (const input of [
      { action: 'list' }, { action: 'export' }, { action: 'ready' },
      { action: 'add', title: 'Package release' }, { action: 'import', data: fixture }
    ]) {
      cli.failure(input, 'CORRUPT_STORE');
      assert.equal(readFileSync(cli.store, 'utf8'), contents);
    }
  }
});
