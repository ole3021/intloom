import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  DEFAULT_WEEK, ROSTER, STORAGE_KEY, FieldError, normalizeTask, validWeek, weekDates,
  readTasks, saveTask, deleteTask, tasksInWeek, filterTasks, weeklyCapacity, weekCsv
} from '../planner.js';

const draft = (overrides = {}) => ({
  title: 'Plan handoff', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '4', status: 'planned', ...overrides
});

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value))
  };
}

function scenario() {
  const storage = memoryStorage();
  const inputs = [
    { title: 'Scope review', estimate: 18 },
    { title: 'Launch checklist', estimate: 8, status: 'active' },
    { title: 'Review changes', estimate: 5, status: 'done' },
    { title: 'Review estimates', assignee: 'Mei', estimate: 3.5 },
    { title: 'Launch next week', assignee: 'Alex', week: '2026-W51', status: 'active', estimate: 7 }
  ];
  return { storage, tasks: inputs.map(input => saveTask(storage, draft(input)).task) };
}

test('a fresh workspace starts in W50 with the whole fixed roster available', () => {
  assert.equal(DEFAULT_WEEK, '2026-W50');
  const tasks = readTasks(memoryStorage());
  assert.deepEqual(tasks, []);
  const { team, people } = weeklyCapacity(tasks);
  assert.deepEqual(team, { load: '0', capacity: 60, remaining: '60', overloaded: false });
  assert.deepEqual(people.map(p => [p.name, p.load, p.capacity, p.overloaded]), [
    ['Alex', '0', 24, false], ['Mei', '0', 20, false], ['Sam', '0', 16, false]
  ]);
});

test('titles trim at the boundary, retain internal newlines and allow 120 characters', () => {
  const task = normalizeTask(draft({ title: ' \n  Specify, "build"\nand test. \t', estimate: '.125' }));
  assert.equal(task.title, 'Specify, "build"\nand test.');
  assert.equal(task.estimate, 0.125);
  const title = 'a'.repeat(119) + '🌱';
  assert.equal(normalizeTask(draft({ title: ' ' + title + ' ' })).title, title);
  assert.equal(normalizeTask(draft({ estimate: 80 })).estimate, 80);
});

test('invalid input identifies its field and leaves saved tasks intact', () => {
  const storage = memoryStorage();
  const { task } = saveTask(storage, draft());
  const before = storage.getItem(STORAGE_KEY);
  const invalid = {
    title: ['', ' \t\r\n', 'a'.repeat(121)],
    estimate: ['', '  ', 0, '-0.1', '80.0001', 'two', NaN, Infinity, null, true],
    week: ['', '2026-W00', '2026-W54', '2025-W53', '2026-W1', '0000-W01'],
    assignee: ['Jamie', 'alex', 'constructor'],
    status: ['blocked', 'Done']
  };
  for (const [field, values] of Object.entries(invalid)) {
    for (const value of values) {
      const input = draft({ [field]: value });
      for (const id of [null, task.id]) {
        assert.throws(() => saveTask(storage, input, id), e => e instanceof FieldError && e.field === field);
      }
      assert.equal(storage.getItem(STORAGE_KEY), before);
    }
  }
});

test('ISO weeks handle leap years, year boundaries and correct Monday–Sunday dates', () => {
  for (const week of ['0001-W01', '2020-W53', '2026-W53', '2032-W53']) assert.ok(validWeek(week));
  for (const week of ['2021-W53', '2024-W53', '2027-W53']) assert.equal(validWeek(week), false);
  const days = week => weekDates(week).map(date => date.toISOString().slice(0, 10));
  assert.deepEqual(days(DEFAULT_WEEK), ['2026-12-07', '2026-12-13']);
  assert.deepEqual(days('2026-W01'), ['2025-12-29', '2026-01-04']);
  assert.deepEqual(days('2026-W53'), ['2026-12-28', '2027-01-03']);
  assert.deepEqual(days('0001-W01'), ['0001-01-01', '0001-01-07']);
  assert.throws(() => weekDates('2026-W54'), FieldError);
});

test('display filters intersect and leave weekly capacity and the collection unchanged', () => {
  const { storage, tasks } = scenario();
  const weekly = tasksInWeek(tasks, DEFAULT_WEEK);
  const before = weeklyCapacity(weekly);
  assert.deepEqual(before.people.map(p => [p.name, p.load, p.remaining, p.overloaded]), [
    ['Alex', '26', '2', true], ['Mei', '3.5', '16.5', false], ['Sam', '0', '16', false]
  ]);
  assert.equal(before.team.load, '29.5');
  const filters = { search: 'laUnCH', assignee: 'Alex', status: 'active' };
  assert.deepEqual(filterTasks(weekly, filters), [tasks[1]]);
  assert.deepEqual(filterTasks(weekly, { ...filters, status: 'done' }), []);
  assert.deepEqual(filterTasks(weekly, { search: ' review ' }), [tasks[0], tasks[2], tasks[3]]);
  assert.deepEqual(filterTasks(weekly, { search: 'review', assignee: 'Mei' }), [tasks[3]]);
  assert.deepEqual(filterTasks(weekly), tasks.slice(0, 4));
  assert.deepEqual(weeklyCapacity(weekly), before);
  assert.deepEqual(readTasks(storage), tasks);
});

test('editing, moving, completing and deleting a task preserve the correct records on reload', () => {
  const { storage, tasks } = scenario();
  const original = tasks[1];
  const fields = { ...original, estimate: '6' };
  const capacity = week => weeklyCapacity(tasksInWeek(readTasks(storage), week));
  assert.equal(capacity(DEFAULT_WEEK).team.load, '29.5'); // Unsaved changes live only in the draft.
  const updated = saveTask(storage, fields, original.id);
  assert.equal(updated.task.id, original.id);
  assert.deepEqual(capacity(DEFAULT_WEEK).people[0], { name: 'Alex', load: '24', capacity: 24, remaining: '0', overloaded: false });
  assert.equal(updated.tasks.length, 5);
  const moved = saveTask(storage, { ...fields, week: '2026-W51' }, original.id).task;
  assert.equal(moved.id, original.id);
  assert.equal(capacity(DEFAULT_WEEK).team.load, '21.5');
  assert.equal(capacity('2026-W51').team.load, '13');
  assert.deepEqual(tasksInWeek(readTasks(storage), '2026-W51'), [moved, tasks[4]]);
  const done = saveTask(storage, { ...moved, status: 'done', assignee: 'Sam' }, original.id).task;
  assert.equal(capacity('2026-W51').team.load, '7');
  assert.deepEqual(readTasks(storage).find(t => t.id === original.id), done);
  deleteTask(storage, original.id);
  assert.deepEqual(readTasks(storage), tasks.filter(t => t.id !== original.id));
  assert.throws(() => saveTask(storage, fields, original.id), /deleted/);
  assert.equal(readTasks(storage).length, 4);
});

test('fractional hours add exactly at, below and above capacity for every person', () => {
  for (const [assignee, capacity] of Object.entries(ROSTER)) {
    const rows = Array.from({ length: capacity * 10 }, () => draft({ assignee, estimate: 0.1 }));
    assert.equal(weeklyCapacity(rows).people.find(p => p.name === assignee).overloaded, false);
    assert.equal(weeklyCapacity(rows).team.load, String(capacity));
    rows.pop();
    const below = weeklyCapacity(rows).people.find(p => p.name === assignee);
    assert.equal(below.remaining, '0.1');
    rows.push(draft({ assignee, estimate: 0.10000001 }));
    const above = weeklyCapacity(rows).people.find(p => p.name === assignee);
    assert.equal(above.overloaded, true);
    assert.equal(above.remaining, '0.00000001');
  }
  const tiny = weeklyCapacity([draft({ estimate: 1e-7 })]);
  assert.equal(tiny.team.load, '0.0000001');
});

test('independent creates always receive distinct IDs, including duplicate titles', () => {
  const storage = memoryStorage();
  for (let i = 0; i < 25; i++) saveTask(storage, draft());
  const entries = readTasks(storage);
  assert.equal(entries.length, 25);
  assert.equal(new Set(entries.map(t => t.id)).size, entries.length);
});

test('a failed write preserves the last snapshot and permits retry with the original input', () => {
  const storage = memoryStorage();
  const { task } = saveTask(storage, draft());
  const full = { ...storage, setItem() { throw new DOMException('Storage is full', 'QuotaExceededError'); } };
  const input = Object.freeze(draft({ title: ' Revised title ' }));
  assert.throws(() => saveTask(full, input, task.id), { name: 'QuotaExceededError' });
  assert.throws(() => deleteTask(full, task.id), { name: 'QuotaExceededError' });
  assert.deepEqual(readTasks(storage), [task]);
  assert.equal(input.title, ' Revised title ');
  assert.equal(saveTask(storage, input, task.id).task.title, 'Revised title');
});

test('unreadable or inconsistent storage is preserved for recovery', () => {
  const storage = memoryStorage();
  const entry = { ...draft(), id: 'existing' };
  for (const raw of ['broken json', '{}', '[null]', JSON.stringify([entry, entry]), JSON.stringify([{ ...entry, status: 'bad' }])]) {
    storage.setItem(STORAGE_KEY, raw);
    assert.throws(() => saveTask(storage, draft()), /could not be read/);
    assert.throws(() => deleteTask(storage, entry.id), /could not be read/);
    assert.equal(storage.getItem(STORAGE_KEY), raw);
  }
});

test('a fresh Node process reads mutations from real file-backed Web Storage', () => {
  const dir = mkdtempSync(join(import.meta.dirname, 'storage-'));
  try {
    const store = join(dir, 'tasks.db');
    const moduleUrl = new URL('../planner.js', import.meta.url).href;
    const run = script => execFileSync(process.execPath, ['--localstorage-file', store, '--input-type=module', '-e',
      'import {readTasks, saveTask, deleteTask} from ' + JSON.stringify(moduleUrl) + ';\n' + script
    ], { encoding: 'utf8' }).trim();
    const id = run('console.log(saveTask(localStorage, ' + JSON.stringify(draft()) + ').task.id)');
    const load = () => JSON.parse(run('console.log(JSON.stringify(readTasks(localStorage)))'));
    assert.deepEqual(load(), [{ id, ...normalizeTask(draft()) }]);
    const moved = draft({ week: '2027-W01', status: 'active' });
    run('saveTask(localStorage, ' + JSON.stringify(moved) + ', ' + JSON.stringify(id) + ')');
    assert.deepEqual(load(), [{ id, ...normalizeTask(moved) }]);
    run('deleteTask(localStorage, ' + JSON.stringify(id) + ')');
    assert.deepEqual(load(), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CSV covers the whole week, preserves all six fields and quotes multiline titles', () => {
  const { storage, tasks } = scenario();
  const title = 'Scope, "confirm"\r\nthen build\nfinish\rreview';
  saveTask(storage, { ...tasks[1], title }, tasks[1].id);
  const collection = readTasks(storage);
  const weekly = tasksInWeek(collection, DEFAULT_WEEK);
  assert.equal(filterTasks(weekly, { status: 'done', assignee: 'Alex' }).length, 1);
  const header = 'id,title,assignee,week,estimate,status';
  const csv = weekCsv(collection, DEFAULT_WEEK);
  assert.equal(csv, [
    header,
    tasks[0].id + ',Scope review,Alex,2026-W50,18,planned',
    tasks[1].id + ',"Scope, ""confirm""\r\nthen build\nfinish\rreview",Alex,2026-W50,8,active',
    tasks[2].id + ',Review changes,Alex,2026-W50,5,done',
    tasks[3].id + ',Review estimates,Mei,2026-W50,3.5,planned'
  ].join('\r\n'));
  assert.ok(!csv.includes(tasks[4].id));
  assert.equal(weekCsv(collection, '2026-W49'), header);
});
