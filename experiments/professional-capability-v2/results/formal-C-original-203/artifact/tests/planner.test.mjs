import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WEEK, ROSTER, STORAGE_KEY, FieldError, TaskStore, validateTask,
  weekDates, adjacentWeek, withinWeek, filterTasks, capacityForWeek, exportWeek,
} from '../planner.js';

const draft = (overrides = {}) => ({
  title: 'Review weekly plan', assignee: 'Alex', week: '2026-W50',
  estimate: '2.5', status: 'planned', ...overrides,
});

function workspace() {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  return { values, storage, store: new TaskStore(() => storage) };
}

function schedule() {
  const { store } = workspace();
  for (const fields of [
    { title: 'Launch review', estimate: 20 },
    { title: 'Launch notes', estimate: 6, status: 'active' },
    { title: 'Launch prep', estimate: 8, status: 'done' },
    { title: 'Launch kit', estimate: 4.5, assignee: 'Mei', status: 'active' },
    { title: 'Launch follow-up', estimate: 10, assignee: 'Sam', week: '2026-W51' },
  ]) store.save(draft(fields));
  return store;
}

test('a new workspace starts at W50 with an empty week and all 60 hours available', () => {
  const { store, values } = workspace();
  assert.equal(DEFAULT_WEEK, '2026-W50');
  assert.deepEqual(ROSTER, { Alex: 24, Mei: 20, Sam: 16 });
  assert.deepEqual(store.read(), []);
  assert.equal(values.size, 0);
  const summary = capacityForWeek(withinWeek(store.read(), DEFAULT_WEEK));
  assert.equal(summary.capacity, 60);
  assert.equal(summary.load, 0);
  assert.deepEqual(summary.people.map(p => [p.load, p.remaining, p.overloaded]), [
    [0, 24, false], [0, 20, false], [0, 16, false],
  ]);
});

test('title length is checked after trimming and preserves internal lines', () => {
  assert.equal(validateTask(draft({ title: '  ' + 'a'.repeat(120) + ' ' })).title.length, 120);
  assert.equal(validateTask(draft({ title: '  Scope\n  review  ' })).title, 'Scope\n  review');
  assert.equal(validateTask(draft({ title: '🎨'.repeat(120) })).title, '🎨'.repeat(120));
  for (const title of ['', ' \n\t  ', 'a'.repeat(121), '🎨'.repeat(121)]) {
    assert.throws(() => validateTask(draft({ title })), { field: 'title' });
  }
});

test('fractional estimates and the inclusive maximum survive conversion to numbers', () => {
  for (const estimate of [Number.MIN_VALUE, '0.000001', '0.125', '5.25', '80.0', 80]) {
    assert.equal(validateTask(draft({ estimate })).estimate, Number(estimate));
  }
});

test('an invalid submission identifies its field and preserves the draft and saved collection', () => {
  const { store, values } = workspace();
  const { task } = store.save(draft());
  const before = values.get(STORAGE_KEY);
  const invalid = {
    title: ['  ', 'x'.repeat(121)],
    estimate: ['', '  ', 'letters', 0, -1, NaN, Infinity, 80.00001, undefined, null],
    week: ['', '2021-W53', '2026-W54', '2026-50', '2026-W00'],
    assignee: ['', 'Morgan', 'constructor'], status: ['blocked', 'all'],
  };
  for (const [field, inputs] of Object.entries(invalid)) {
    for (const value of inputs) {
      const changed = draft({ [field]: value });
      assert.throws(() => store.save(changed, task.id), error =>
        error instanceof FieldError && error.field === field && error.message.length > 0);
      assert.deepEqual(changed, draft({ [field]: value }));
      assert.equal(values.get(STORAGE_KEY), before);
    }
  }
});

test('ISO week ranges and adjacent-week navigation handle calendar boundaries', () => {
  for (const [week, start, end] of [
    ['2026-W50', '2026-12-07', '2026-12-13'],
    ['2026-W01', '2025-12-29', '2026-01-04'],
    ['2026-W53', '2026-12-28', '2027-01-03'],
    ['2020-W53', '2020-12-28', '2021-01-03'],
    ['2024-W09', '2024-02-26', '2024-03-03'],
  ]) {
    const result = weekDates(week);
    assert.equal(result.start.toISOString().slice(0, 10), start);
    assert.equal(result.end.toISOString().slice(0, 10), end);
  }
  assert.equal(weekDates('2025-W53'), null);
  assert.equal(adjacentWeek('2021-W01', -1), '2020-W53');
  assert.equal(adjacentWeek('2026-W53', 1), '2027-W01');
  assert.equal(adjacentWeek('0001-W01', -1), null);
  assert.equal(adjacentWeek('9999-W52', 1), null);
});

test('a real Web Storage file restores all task fields in a fresh Node process', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const dir = mkdtempSync(join(root, '.weekcraft-test-'));
  function run(body) {
    const source = "import { TaskStore } from './planner.js'; const store = new TaskStore(() => localStorage); " + body;
    const result = spawnSync(process.execPath, [
      '--localstorage-file=' + join(dir, 'storage'), '--input-type=module', '-e', source,
    ], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  try {
    const task = run('console.log(JSON.stringify(store.save(' + JSON.stringify(draft({ title: '  Estimate handoff  ' })) + ').task));');
    assert.equal(typeof task.id, 'string');
    assert.ok(task.id.length > 0);
    assert.equal(task.title, 'Estimate handoff');
    assert.equal(task.estimate, 2.5);
    assert.deepEqual(run('console.log(JSON.stringify(store.read()));'), [task]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('discarding an edited draft leaves the stored row intact', () => {
  const { store } = workspace();
  const { task } = store.save(draft());
  const [unsaved] = store.read();
  unsaved.title = 'Different draft';
  unsaved.assignee = 'Sam';
  unsaved.week = '2026-W51';
  assert.deepEqual(store.read(), [task]);
});

test('duplicate titles have separate IDs and one can be deleted after editing the other', () => {
  const { store, storage } = workspace();
  const first = store.save(draft()).task;
  const second = store.save(draft()).task;
  assert.notEqual(first.id, second.id);
  const updated = store.save({ ...second, assignee: 'Mei', estimate: '7.75' }, second.id).task;
  assert.equal(updated.id, second.id);
  store.remove(first.id);
  const reopened = new TaskStore(() => storage);
  assert.deepEqual(reopened.read(), [updated]);
  assert.throws(() => reopened.save(first, first.id), /deleted/);
});

test('capacity excludes done tasks and other weeks, and overload requires exceeding the limit', () => {
  const store = schedule();
  const summary = () => capacityForWeek(withinWeek(store.read(), DEFAULT_WEEK));
  assert.deepEqual(summary(), {
    people: [
      { name: 'Alex', load: 26, capacity: 24, remaining: -2, overloaded: true },
      { name: 'Mei', load: 4.5, capacity: 20, remaining: 15.5, overloaded: false },
      { name: 'Sam', load: 0, capacity: 16, remaining: 16, overloaded: false },
    ],
    capacity: 60, load: 30.5,
  });
  const notes = store.read().find(t => t.title === 'Launch notes');
  store.save({ ...notes, estimate: 4 }, notes.id);
  assert.equal(summary().load, 28.5);
  assert.deepEqual(summary().people[0], {
    name: 'Alex', load: 24, capacity: 24, remaining: 0, overloaded: false,
  });
  store.save({ ...notes, estimate: 4, status: 'done' }, notes.id);
  assert.equal(summary().people[0].load, 20);
  assert.equal(summary().load, 24.5);
});

test('decimal estimates do not introduce phantom overloads or hours remaining', () => {
  const sum = (...hours) => capacityForWeek(hours.map(estimate => draft({ estimate })));
  assert.equal(sum(0.1, 0.2).load, 0.3);
  assert.equal(sum(23.8, 0.1, 0.1).people[0].remaining, 0);
  assert.equal(sum(23.8, 0.1, 0.1).people[0].overloaded, false);
  assert.equal(sum(0.00000001, 0.00000002).load, 0.00000003);
  assert.equal(sum(23.75, 0.251).people[0].remaining, -0.001);
});

test('a sub-precision excess survives storage, the capacity comparison and the team sum', () => {
  const { store } = workspace();
  const saveHours = (assignee, estimate) => store.save(draft({ assignee, estimate, status: 'active' }));
  saveHours('Alex', 24);
  saveHours('Mei', 20);
  const summary = () => capacityForWeek(withinWeek(store.read(), DEFAULT_WEEK));
  assert.equal(summary().people[0].remaining, 0);
  assert.equal(summary().people[0].overloaded, false);

  const extra = saveHours('Alex', '0.000000000000001').task;
  assert.deepEqual(summary().people[0], {
    name: 'Alex', capacity: 24, load: '24.000000000000001', remaining: -1e-15, overloaded: true,
  });
  assert.equal(summary().load, '44.000000000000001');

  store.save({ ...extra, status: 'done' }, extra.id);
  assert.equal(summary().people[0].remaining, 0);
  assert.equal(summary().people[0].overloaded, false);
  assert.equal(summary().load, 44);
});

test('moving an active task updates both weeks and keeps its original ID', () => {
  const store = schedule();
  const original = store.read().find(t => t.assignee === 'Sam');
  const moved = store.save({ ...original, week: DEFAULT_WEEK, status: 'active' }, original.id);
  assert.equal(moved.task.id, original.id);
  const oldWeek = withinWeek(store.read(), original.week);
  const newWeek = withinWeek(store.read(), DEFAULT_WEEK);
  assert.deepEqual(oldWeek, []);
  assert.equal(capacityForWeek(oldWeek).load, 0);
  assert.equal(capacityForWeek(newWeek).load, 40.5);
  assert.equal(capacityForWeek(newWeek).people[2].load, 10);
  assert.equal(newWeek.filter(t => t.id === original.id).length, 1);
});

test('case-insensitive search intersects with both filters without changing totals or records', () => {
  const store = schedule();
  const all = store.read();
  const week = withinWeek(all, DEFAULT_WEEK);
  const before = capacityForWeek(week);
  const filter = { search: 'LaUnCh', assignee: 'Alex', status: 'active' };
  assert.deepEqual(filterTasks(week, filter).map(t => t.title), ['Launch notes']);
  assert.deepEqual(filterTasks(week, { ...filter, search: 'kit' }), []);
  assert.equal(filterTasks(week).length, 4);
  assert.deepEqual(capacityForWeek(week), before);
  assert.deepEqual(store.read(), all);
  assert.equal(store.read().length, 5);
});

test('mutations use the latest saved collection when multiple store instances are open', () => {
  const { store, storage } = workspace();
  const other = new TaskStore(() => storage);
  const first = store.save(draft()).task;
  const [edit] = other.read();
  const second = store.save(draft({ title: 'Later addition' })).task;
  other.save({ ...edit, status: 'done' }, first.id);
  assert.deepEqual(store.read(), [{ ...first, status: 'done' }, second]);
});

test('a failed write leaves the draft and persisted records available for retry', () => {
  const { store, storage, values } = workspace();
  const before = store.save(draft()).task;
  const draftEdit = { ...before, title: 'Revised estimate' };
  const setter = storage.setItem;
  storage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => store.save(draftEdit, before.id), /save to this device/);
  assert.throws(() => store.remove(before.id), /save to this device/);
  assert.deepEqual(JSON.parse(values.get(STORAGE_KEY)), [before]);
  assert.equal(draftEdit.title, 'Revised estimate');
  storage.setItem = setter;
  assert.deepEqual(store.save(draftEdit, before.id).tasks, [draftEdit]);
});

test('unreadable or corrupt storage cannot be overwritten with an empty collection', () => {
  const { store, values } = workspace();
  for (const raw of ['bad json', '{}', 'null', '[{"id":""}]']) {
    values.set(STORAGE_KEY, raw);
    assert.throws(() => store.save(draft()), /stored data has been preserved/);
    assert.equal(values.get(STORAGE_KEY), raw);
  }
  const blocked = new TaskStore(() => { throw new Error('access denied'); });
  assert.throws(() => blocked.read(), /Allow local storage/);
});

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && ch === ',') {
      row.push(field);
      field = '';
    } else if (!quoted && ch === '\r' && text[i + 1] === '\n') {
      rows.push([...row, field]);
      row = [];
      field = '';
      i++;
    } else {
      field += ch;
    }
  }
  assert.equal(quoted, false);
  return [...rows, [...row, field]];
}

test('CSV round-trips all weekly tasks and special characters while the list is filtered', () => {
  const store = schedule();
  const title = 'Design, "review"\r\nMei\nSam\rAlex';
  store.save(draft({ title, status: 'done' }));
  const tasks = store.read();
  const week = withinWeek(tasks, DEFAULT_WEEK);
  const visible = filterTasks(week, { search: 'NOTES', assignee: 'Alex', status: 'active' });
  assert.equal(visible.length, 1);
  const { filename, content } = exportWeek(tasks, DEFAULT_WEEK);
  assert.equal(filename, 'weekcraft-2026-W50.csv');
  assert.equal(content.split('\r\n')[0], 'id,title,assignee,week,estimate,status');
  const [header, ...rows] = parseCsv(content);
  assert.deepEqual(rows, week.map(task => header.map(key => String(task[key]))));
  assert.equal(rows.length, 5);
  assert.equal(rows.filter(row => row.at(-1) === 'done').length, 2);
  assert.equal(rows.at(-1)[1], title);
  assert.equal(exportWeek(tasks, '2026-W49').content, 'id,title,assignee,week,estimate,status');
});
