import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WEEK, ROSTER, STORAGE_KEY, FieldError, normalizeTask, weekStart, shiftWeek,
  readTasks, saveTask, deleteTask, tasksInWeek, matchingTasks, weeklyCapacity, exportWeek
} from '../planner.js';

const draft = {
  title: 'Review launch brief', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '18', status: 'planned'
};
const nextWeek = '2026-W51';

function workspace() {
  const files = new Map();
  return { getItem: key => files.get(key) ?? null, setItem: (key, value) => files.set(key, String(value)) };
}

test('fresh workspace starts empty in week 50 with 60 hours available', () => {
  assert.equal(DEFAULT_WEEK, '2026-W50');
  const tasks = readTasks(workspace());
  assert.deepEqual(tasks, []);
  const { people, load, capacity } = weeklyCapacity(tasks);
  assert.deepEqual(people.map(person => [person.name, person.capacity]), [['Alex', 24], ['Mei', 20], ['Sam', 16]]);
  assert.equal(load, 0);
  assert.equal(capacity, 60);
  for (const person of people) {
    assert.equal(person.remaining, ROSTER[person.name]);
    assert.equal(person.load, 0);
    assert.equal(person.overloaded, false);
  }
});

test('ISO week math handles week 53, cross-year Mondays and leap years', () => {
  assert.equal(weekStart(DEFAULT_WEEK).toISOString().slice(0, 10), '2026-12-07');
  assert.equal(weekStart('2020-W01').toISOString().slice(0, 10), '2019-12-30');
  assert.equal(weekStart('0001-W01').toISOString().slice(0, 10), '0001-01-01');
  assert.equal(shiftWeek('2020-W53', 1), '2021-W01');
  assert.equal(shiftWeek('2027-W01', -1), '2026-W53');
  assert.equal(shiftWeek('2025-W01', -1), '2024-W52');
  assert.equal(shiftWeek('9999-W52', 1), '9999-W52');
  assert.equal(shiftWeek('0001-W01', -1), '0001-W01');
  for (const invalid of ['2025-W53', '2026-W00', '0000-W02', '2026-W54', '2026-W1', '', null]) {
    assert.equal(weekStart(invalid), null);
  }
});

test('normalization trims titles, preserves internal newlines and accepts numeric boundaries', () => {
  assert.deepEqual(normalizeTask({ ...draft, title: '  Review\nbrief  ' }), {
    title: 'Review\nbrief', assignee: 'Alex', week: DEFAULT_WEEK, estimate: 18, status: 'planned'
  });
  assert.equal(normalizeTask({ ...draft, title: 'x'.repeat(120), estimate: 80 }).estimate, 80);
  assert.equal(normalizeTask({ ...draft, estimate: '0.00001' }).estimate, 0.00001);
});

test('validation identifies the invalid field without writing any change', () => {
  const storage = workspace();
  saveTask(storage, draft);
  const before = storage.getItem(STORAGE_KEY);
  const invalid = {
    title: ['', '  \n ', 'x'.repeat(121), null],
    estimate: ['', '  ', -1, 0, '80.01', Infinity, NaN, '3hours', undefined, null, true],
    week: ['2025-W53', '2025-05-01', '2026-W2'],
    assignee: ['alex', 'Morgan', 'constructor', ['Alex']],
    status: ['Done', 'cancelled', '']
  };
  for (const [field, values] of Object.entries(invalid)) {
    for (const value of values) {
      assert.throws(() => saveTask(storage, { ...draft, [field]: value }), error =>
        error instanceof FieldError && error.field === field && error.message.length > 10);
      assert.equal(storage.getItem(STORAGE_KEY), before);
    }
  }
});

test('loads follow edits to an existing ID, with a strict overload threshold and done exclusion', () => {
  const storage = workspace();
  saveTask(storage, draft);
  let { tasks, task } = saveTask(storage, { ...draft, title: 'Triage', status: 'active', estimate: 6 });
  const originalId = task.id;
  const stats = () => weeklyCapacity(tasksInWeek(tasks, DEFAULT_WEEK));
  assert.equal(stats().people[0].load, 24);
  assert.equal(stats().people[0].remaining, 0);
  assert.equal(stats().people[0].overloaded, false);

  ({ tasks, task } = saveTask(storage, { ...task, estimate: 6.5 }, task));
  assert.equal(stats().people[0].load, 24.5);
  assert.equal(stats().people[0].remaining, -0.5);
  assert.equal(stats().people[0].overloaded, true);
  assert.equal(stats().load, 24.5);

  ({ tasks, task } = saveTask(storage, { ...task, assignee: 'Mei' }, task));
  assert.deepEqual(stats().people.map(person => person.load), [18, 6.5, 0]);
  assert.equal(stats().load, 24.5);

  ({ tasks, task } = saveTask(storage, { ...task, status: 'done' }, task));
  assert.equal(task.id, originalId);
  assert.equal(tasks.length, 2);
  assert.equal(stats().load, 18);
  assert.equal(stats().people[1].remaining, 20);
  assert.deepEqual(readTasks(storage), tasks);
});

test('fractional estimates sum at their entered decimal precision', () => {
  const tasks = [
    { ...draft, estimate: 23 },
    ...Array.from({ length: 10 }, () => ({ ...draft, estimate: 0.1 }))
  ];
  let [alex] = weeklyCapacity(tasks).people;
  assert.equal(alex.load, 24);
  assert.equal(alex.overloaded, false);
  tasks.push({ ...draft, estimate: 1e-7 });
  [alex] = weeklyCapacity(tasks).people;
  assert.equal(alex.load, 24.0000001);
  assert.equal(alex.remaining, -1e-7);
  assert.equal(alex.overloaded, true);
});

test('an excess smaller than the spacing between Numbers at 24 survives person and team totals', () => {
  const storage = workspace();
  saveTask(storage, { ...draft, estimate: 24 });
  saveTask(storage, { ...draft, assignee: 'Mei', estimate: 20 });
  const { tasks } = saveTask(storage, { ...draft, estimate: '1e-15', status: 'active' });
  const { people: [alex, mei], loadText } = weeklyCapacity(tasks);
  assert.equal(alex.overloaded, true);
  assert.equal(alex.loadText, '24.000000000000001');
  assert.equal(alex.remainingText, '-0.000000000000001');
  assert.equal(loadText, '44.000000000000001');
  assert.equal(mei.loadText, '20');
  assert.equal(mei.remainingText, '0');
  assert.equal(mei.overloaded, false);
});

test('combined filters act on one week without changing stored tasks or capacity', () => {
  const storage = workspace();
  const examples = [
    { title: 'Review A', estimate: 5 }, { title: 'Review B', estimate: 3, status: 'done' },
    { title: 'Review C', estimate: 2, assignee: 'Sam' }, { title: 'Kickoff', estimate: 1 },
    { title: 'Review D', week: nextWeek }
  ];
  for (const entry of examples) saveTask(storage, { ...draft, ...entry });
  const all = readTasks(storage);
  const inWeek = tasksInWeek(all, DEFAULT_WEEK);
  const counts = weeklyCapacity(inWeek);
  const filtered = matchingTasks(inWeek, { search: 'rEVieW', assignee: 'Alex', status: 'planned' });
  assert.deepEqual(filtered.map(task => task.title), ['Review A']);
  assert.equal(matchingTasks(inWeek, { assignee: 'Mei' }).length, 0);
  assert.equal(matchingTasks(inWeek).length, 4);
  assert.deepEqual(readTasks(storage), all);
  assert.deepEqual(weeklyCapacity(inWeek), counts);
  assert.equal(counts.load, 8);
  assert.equal(weeklyCapacity(tasksInWeek(all, nextWeek)).load, 18);
});

test('moving a task changes both weeks, cancelled drafts and duplicate titles preserve identity', () => {
  const storage = workspace();
  const a = saveTask(storage, draft).task;
  const b = saveTask(storage, draft).task;
  assert.notEqual(a.id, b.id);
  const abandoned = { ...a, week: nextWeek, estimate: 4, title: 'Changed my mind' };
  assert.deepEqual(readTasks(storage), [a, b]);
  const { tasks, task } = saveTask(storage, { ...abandoned, title: 'Ready' }, a);
  assert.deepEqual(tasksInWeek(tasks, DEFAULT_WEEK), [b]);
  assert.deepEqual(tasksInWeek(tasks, nextWeek), [task]);
  assert.equal(task.id, a.id);
  assert.equal(weeklyCapacity(tasksInWeek(tasks, nextWeek)).load, 4);
  assert.deepEqual(deleteTask(storage, b), [task]);
  assert.deepEqual(readTasks(storage), [task]);
});

test('CSV keeps all selected-week rows and escapes a comma, a quote and embedded line breaks', () => {
  const storage = workspace();
  const multiline = 'Draft, "rev B"\nFollow-up\r\nNotes';
  const a = saveTask(storage, { ...draft, title: multiline }).task;
  const b = saveTask(storage, { ...draft, title: 'Approved', assignee: 'Mei', status: 'done', estimate: 0.5 }).task;
  const { tasks } = saveTask(storage, { ...draft, week: nextWeek });
  assert.deepEqual(matchingTasks(tasksInWeek(tasks, DEFAULT_WEEK), { search: 'APPROVED' }), [b]);
  const header = 'id,title,assignee,week,estimate,status';
  assert.equal(exportWeek(tasks, DEFAULT_WEEK), [
    header, a.id + ',"Draft, ""rev B""\nFollow-up\r\nNotes",Alex,2026-W50,18,planned',
    b.id + ',Approved,Mei,2026-W50,0.5,done'
  ].join('\r\n'));
  assert.equal(exportWeek(tasks, '2026-W01'), header);
});

test('stale edits and deletes cannot overwrite another tab’s changes', () => {
  const storage = workspace();
  const a = saveTask(storage, draft).task;
  const b = saveTask(storage, { ...draft, assignee: 'Mei' }).task;
  const { task: updated } = saveTask(storage, { ...a, title: 'Revised' }, a);
  assert.throws(() => saveTask(storage, { ...a, estimate: 5 }, a), /changed in another tab/);
  assert.throws(() => deleteTask(storage, a), /changed in another tab/);
  assert.deepEqual(readTasks(storage), [updated, b]);
  deleteTask(storage, updated);
  assert.throws(() => saveTask(storage, a, a), /already been deleted/);
  assert.deepEqual(readTasks(storage), [b]);
});

test('failed persistence preserves the last stored task, original edit and new draft', () => {
  const storage = workspace();
  const a = saveTask(storage, draft).task;
  storage.setItem = () => { throw new Error('Quota exceeded'); };
  const modified = { ...a, estimate: 4, title: 'Updated brief' };
  assert.throws(() => saveTask(storage, modified, a), /Quota exceeded/);
  assert.throws(() => deleteTask(storage, a), /Quota exceeded/);
  assert.deepEqual(readTasks(storage), [a]);
  assert.equal(modified.estimate, 4);
  assert.equal(modified.title, 'Updated brief');
});

test('unreadable saved data is preserved on the next attempted write', () => {
  const storage = workspace();
  for (const value of ['[bad', 'null', '{}', '[{"id":42}]']) {
    storage.setItem(STORAGE_KEY, value);
    assert.throws(() => saveTask(storage, draft), /could not be read/);
    assert.equal(storage.getItem(STORAGE_KEY), value);
  }
});

test('real localStorage survives a process restart with week membership and stable IDs intact', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const temp = mkdtempSync(join(root, '.weekcraft-storage-'));
  const run = code => JSON.parse(execFileSync(process.execPath, [
    '--localstorage-file=' + join(temp, 'tasks.sqlite'), '--input-type=module', '-e',
    "import { readTasks, saveTask, deleteTask } from './planner.js';\n" + code
  ], { cwd: root, encoding: 'utf8' }));
  try {
    const original = run(`
      const entry = ${JSON.stringify(draft)};
      saveTask(localStorage, entry);
      console.log(JSON.stringify(saveTask(localStorage, { ...entry, week: '2026-W51' }).tasks));
    `);
    const after = run(`
      const [first, second] = readTasks(localStorage);
      saveTask(localStorage, { ...second, title: 'Moved', week: first.week }, second);
      console.log(JSON.stringify(deleteTask(localStorage, first)));
    `);
    const reloaded = run('console.log(JSON.stringify(readTasks(localStorage)))');
    assert.equal(original.length, 2);
    assert.deepEqual(reloaded, [{ ...original[1], title: 'Moved', week: DEFAULT_WEEK }]);
    assert.deepEqual(reloaded, after);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
