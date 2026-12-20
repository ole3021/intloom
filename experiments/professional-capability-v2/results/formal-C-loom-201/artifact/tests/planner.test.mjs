import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, weekBounds, validateTask, saveTask, deleteTask,
  updateLedger, loadLedger, tasksForWeek, filterTasks, capacityForWeek, weekCsv
} from '../planner.js';

const draft = { title: 'Layout review', assignee: 'Alex', week: '2026-W50', estimate: '24', status: 'planned' };

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

test('fresh storage opens on the specified week with all 60 hours available', () => {
  assert.equal(DEFAULT_WEEK, '2026-W50');
  const tasks = loadLedger(memoryStorage());
  assert.deepEqual(tasks, []);
  const { load, capacity, people } = capacityForWeek(tasks);
  assert.equal(load, 0);
  assert.equal(capacity, 60);
  assert.deepEqual(people.map(p => [p.name, p.capacity, p.load, p.overloaded]), [
    ['Alex', 24, 0, false], ['Mei', 20, 0, false], ['Sam', 16, 0, false]
  ]);
});

test('validation trims the title, accepts the limits, fractions and embedded newlines', () => {
  assert.equal(validateTask({ ...draft, title: ' \nWide, "ruled"\nledger \t' }).title, 'Wide, "ruled"\nledger');
  assert.equal(validateTask({ ...draft, title: 'a'.repeat(120), estimate: '80' }).estimate, 80);
  for (const value of ['0.125', '1e-7', '2.25']) {
    assert.equal(validateTask({ ...draft, estimate: value }).estimate, Number(value));
  }
});

test('invalid fields produce actionable, field-specific errors without changing stored data', () => {
  const storage = memoryStorage();
  updateLedger(storage, current => saveTask(current, draft));
  const before = storage.getItem(STORAGE_KEY);
  const invalid = {
    title: ['', '   \t\n', 'x'.repeat(121)],
    assignee: ['all', 'Jo', 'constructor', 'toString', ['Mei']],
    week: ['', '2026-W00', '2021-W53', '2026-W54', '2026-12-07', ['2026-W50']],
    estimate: ['', ' ', 0, -1, 80.0001, Infinity, -Infinity, NaN, '3h', null, true],
    status: ['', 'hold', 'Active']
  };
  for (const [field, values] of Object.entries(invalid)) {
    for (const value of values) {
      assert.throws(() => updateLedger(storage, current => saveTask(current, { ...draft, [field]: value })),
        error => error instanceof FieldError && error.field === field && error.message.length > 10);
      assert.equal(storage.getItem(STORAGE_KEY), before);
    }
  }
});

test('ISO week bounds include true week 53 and cross calendar years in UTC', () => {
  const dates = week => Object.values(weekBounds(week)).map(date => date.toISOString().slice(0, 10));
  assert.deepEqual(dates(DEFAULT_WEEK), ['2026-12-07', '2026-12-13']);
  assert.deepEqual(dates('2026-W53'), ['2026-12-28', '2027-01-03']);
  assert.deepEqual(dates('2025-W01'), ['2024-12-30', '2025-01-05']);
  assert.deepEqual(dates('0001-W01'), ['0001-01-01', '0001-01-07']);
  for (const week of ['0000-W01', '2025-W53', '2026-W5', '2026-W50x']) assert.equal(weekBounds(week), null);
});

function exampleLedger() {
  const storage = memoryStorage();
  for (const changes of [
    { title: '  Layout review  ' },
    { title: 'Proof', estimate: 0.5, status: 'active' },
    { title: 'Layout notes', assignee: 'Mei', estimate: 8, status: 'done' },
    { title: 'Type studies', assignee: 'Sam', estimate: 6 },
    { title: 'Handoff', estimate: 4, week: '2026-W51' }
  ]) updateLedger(storage, tasks => saveTask(tasks, { ...draft, ...changes }));
  return storage;
}

test('week isolation, combined display filters and weekly loads use the same ledger', () => {
  const tasks = loadLedger(exampleLedger());
  assert.equal(new Set(tasks.map(t => t.id)).size, 5);
  const week = tasksForWeek(tasks, DEFAULT_WEEK);
  assert.equal(week.length, 4);
  assert.equal(week[0].title, 'Layout review');
  const filters = { query: 'LAYOUT', assignee: 'Alex', status: 'planned' };
  assert.deepEqual(filterTasks(week, filters), [week[0]]);
  assert.deepEqual(filterTasks(week, { ...filters, status: 'done' }), []);
  assert.deepEqual(filterTasks(week, { ...filters, assignee: 'Mei', status: 'done' }), [week[2]]);
  assert.deepEqual(filterTasks(week), week);
  const summary = capacityForWeek(week);
  assert.equal(summary.load, 30.5);
  assert.deepEqual(summary.people.map(p => [p.load, p.overloaded]), [[24.5, true], [0, false], [6, false]]);
  assert.equal(capacityForWeek(tasksForWeek(tasks, '2026-W51')).load, 4);
});

test('drafts are isolated, edits retain ID and position, reassignments and deletions persist', () => {
  const storage = exampleLedger();
  const original = loadLedger(storage);
  const [review, proof, notes, study, handoff] = original;
  const edit = { ...review, title: 'Draft only', estimate: 12 };
  assert.notDeepEqual(edit, review);
  assert.deepEqual(loadLedger(storage), original);
  updateLedger(storage, current => saveTask(current, { ...proof, status: 'done' }, proof));
  let after = loadLedger(storage);
  assert.equal(after[1].id, proof.id);
  assert.equal(after[1].status, 'done');
  assert.equal(capacityForWeek(tasksForWeek(after, DEFAULT_WEEK)).people[0].overloaded, false);
  assert.equal(capacityForWeek(tasksForWeek(after, DEFAULT_WEEK)).load, 30);
  updateLedger(storage, current => saveTask(current, { ...study, week: '2026-W51', assignee: 'Mei' }, study));
  after = loadLedger(storage);
  assert.deepEqual(after.map(t => t.id), original.map(t => t.id));
  assert.equal(capacityForWeek(tasksForWeek(after, DEFAULT_WEEK)).load, 24);
  assert.deepEqual(capacityForWeek(tasksForWeek(after, '2026-W51')).people.map(p => p.load), [4, 6, 0]);
  updateLedger(storage, current => deleteTask(current, review));
  assert.deepEqual(loadLedger(storage).map(t => t.id), [proof, notes, study, handoff].map(t => t.id));
});

test('fractional hours can fill a week exactly or exceed it by a small fraction', () => {
  const week = Array.from({ length: 100 }, () => ({ ...draft, estimate: 0.24 }));
  assert.equal(capacityForWeek(week).load, 24);
  assert.equal(capacityForWeek(week).people[0].overloaded, false);
  week.push({ ...draft, estimate: 1e-7 });
  assert.equal(capacityForWeek(week).load, 24.0000001);
  assert.equal(capacityForWeek(week).people[0].overloaded, true);
});

test('a persisted 1e-15 hour task tips both a full person and a full team over capacity', () => {
  const storage = memoryStorage();
  for (const [assignee, estimate] of [['Alex', 24], ['Mei', 20], ['Sam', 16]]) {
    updateLedger(storage, tasks => saveTask(tasks, { ...draft, assignee, estimate, status: 'active' }));
  }
  const summary = () => capacityForWeek(tasksForWeek(loadLedger(storage), DEFAULT_WEEK));
  const full = summary();
  assert.equal(full.people[0].load, 24);
  assert.equal(full.people[0].overloaded, false);
  updateLedger(storage, tasks => saveTask(tasks, { ...draft, title: 'Final check', estimate: '1e-15', status: 'active' }));
  const over = summary();
  for (const [entry, expectedLoad] of [[over.people[0], '24.000000000000001'], [over, '60.000000000000001']]) {
    assert.equal(String(entry.load), expectedLoad);
    assert.equal(entry.overloaded, true);
    assert.equal(entry.balance, '0.000000000000001');
  }
  assert.equal(full.people[0].balance, '0');
  assert.equal(full.balance, '0');
  assert.equal(full.overloaded, false);
});

test('another writer’s additions survive and stale edits or deletions report a conflict', () => {
  const storage = memoryStorage();
  const [first] = updateLedger(storage, current => saveTask(current, draft));
  updateLedger(storage, current => saveTask(current, { ...draft, title: 'Another task' }));
  const updated = updateLedger(storage, current => saveTask(current, { ...draft, title: 'Changed' }, first));
  assert.equal(updated.length, 2);
  assert.throws(() => updateLedger(storage, current => deleteTask(current, first)), /changed/);
  assert.throws(() => updateLedger(storage, current => saveTask(current, draft, first)), /changed/);
  updateLedger(storage, current => deleteTask(current, updated[0]));
  assert.throws(() => updateLedger(storage, current => saveTask(current, draft, first)), /removed/);
  assert.equal(loadLedger(storage)[0].title, 'Another task');
});

test('corrupt or unsupported storage is preserved and write failures reach the caller', () => {
  const storage = memoryStorage();
  for (const invalid of ['bad JSON', '{"version":2,"tasks":[]}', '{"version":1,"tasks":{}}',
    JSON.stringify({ version: 1, tasks: [{ id: 'one', ...draft }, { id: 'one', ...draft }] })]) {
    storage.setItem(STORAGE_KEY, invalid);
    assert.throws(() => updateLedger(storage, current => saveTask(current, draft)), /preserved/);
    assert.equal(storage.getItem(STORAGE_KEY), invalid);
  }
  const blocked = { getItem: () => null, setItem: () => { throw new Error('Storage full'); } };
  assert.throws(() => updateLedger(blocked, current => saveTask(current, draft)), /Storage full/);
});

test('CSV escapes titles and IDs, keeps every selected-week row, and exports an empty header', () => {
  const header = 'id,title,assignee,week,estimate,status';
  const special = { id: 'id,1', ...draft, title: 'Briefing, "round 2"\r\nNext line', estimate: 1.75 };
  const done = { ...special, id: '2', title: 'Notes', status: 'done' };
  const tasks = [special, done, { ...done, id: '3', week: '2027-W01' }];
  const filtered = filterTasks(tasksForWeek(tasks, DEFAULT_WEEK), { status: 'planned' });
  assert.equal(filtered.length, 1);
  assert.equal(weekCsv(tasks, DEFAULT_WEEK), [
    header, '"id,1","Briefing, ""round 2""\r\nNext line",Alex,2026-W50,1.75,planned',
    '2,Notes,Alex,2026-W50,1.75,done'
  ].join('\r\n'));
  for (const newline of ['\r', '\n']) {
    assert.ok(weekCsv([{ ...done, title: 'A' + newline + 'B' }], DEFAULT_WEEK).includes('"A' + newline + 'B"'));
  }
  assert.equal(weekCsv(tasks, '2026-W51'), header);
});

test('native Web Storage persists a generated task across fresh Node processes', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const dir = await mkdtemp(join(root, '.test-storage-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const run = script => execFileSync(process.execPath, [
    '--localstorage-file=' + join(dir, 'storage'), '--input-type=module', '-e', script
  ], { cwd: root, encoding: 'utf8' }).trim();
  const stored = run("import { updateLedger, saveTask } from './planner.js'; const [task] = updateLedger(localStorage, tasks => saveTask(tasks, " + JSON.stringify(draft) + ")); console.log(JSON.stringify(task));");
  const loaded = run("import { loadLedger } from './planner.js'; console.log(JSON.stringify(loadLedger(localStorage)[0]));");
  assert.equal(loaded, stored);
  assert.ok(JSON.parse(loaded).id);
});
