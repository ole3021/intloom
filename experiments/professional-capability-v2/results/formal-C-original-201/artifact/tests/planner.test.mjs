import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  DEFAULT_WEEK, ROSTER, TASK_KEY, capacityFor, csvForWeek, dateRange,
  forWeek, matchingTasks, shiftWeek, taskStore, validateTask, weekStart
} from '../planner.js';

const w50 = '2026-W50';
const w51 = '2026-W51';
const base = { title: 'Backlog', assignee: 'Alex', week: w50, estimate: 24, status: 'planned' };
const csvHeader = 'id,title,assignee,week,estimate,status';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value))
  };
}

test('first visit starts in W50 with an empty collection and the fixed roster', () => {
  assert.equal(DEFAULT_WEEK, w50);
  const tasks = taskStore(memoryStorage()).read();
  assert.deepEqual(tasks, []);
  const summary = capacityFor(tasks);
  assert.deepEqual(summary, {
    capacity: 60, load: 0, free: 60, loadText: '0', freeText: '60', overloaded: false,
    people: Object.entries({ Alex: 24, Mei: 20, Sam: 16 }).map(([name, capacity]) =>
      ({ name, capacity, load: 0, free: capacity, overloaded: false, loadText: '0', freeText: String(capacity) }))
  });
});

test('title and hour limits are validated after trimming', () => {
  for (const title of ['', ' \t\n', 'a'.repeat(121)]) {
    assert.ok(validateTask({ ...base, title }).errors.title);
  }
  const title = 'a'.repeat(120);
  for (const estimate of ['0.25', 0.001, 79.999, 80]) {
    const valid = validateTask({ ...base, title: '  ' + title + '\n', estimate });
    assert.deepEqual(valid.errors, {});
    assert.equal(valid.value.title, title);
    assert.equal(valid.value.estimate, Number(estimate));
  }
  for (const estimate of ['', '  ', 'no hours', null, false, [], 0, -1, 80.001, NaN, Infinity]) {
    assert.ok(validateTask({ ...base, estimate }).errors.estimate, String(estimate));
  }
  assert.deepEqual(Object.keys(validateTask({}).errors).sort(),
    ['assignee', 'estimate', 'status', 'title', 'week']);
  for (const assignee of ['all', 'Jo', 'toString']) {
    assert.ok(validateTask({ ...base, assignee }).errors.assignee);
  }
  assert.ok(validateTask({ ...base, status: 'completed' }).errors.status);
});

test('week navigation uses actual ISO weeks, including 53-week years', () => {
  assert.equal(weekStart(w50).toISOString(), '2026-12-07T00:00:00.000Z');
  assert.match(dateRange(w50), /December.*7.*13.*2026/);
  for (const invalid of ['2026-W00', '2026-W54', '2025-W53', '2026-W1', '0000-W01', '2026', undefined]) {
    assert.equal(weekStart(invalid), null);
    assert.ok(validateTask({ ...base, week: invalid }).errors.week);
  }
  assert.equal(shiftWeek('2026-W53', 1), '2027-W01');
  assert.equal(shiftWeek('2026-W01', -1), '2025-W52');
  assert.equal(shiftWeek('2027-W01', -1), '2026-W53');
  assert.equal(shiftWeek('0001-W01', -1), '0001-W01');
  assert.equal(weekStart('0099-W01').getUTCFullYear(), 98);
});

test('an entire weekly planning session keeps stable IDs, independent views and totals', () => {
  const storage = memoryStorage();
  const db = taskStore(storage);
  const first = db.save({ ...base, title: ' Backlog ' });
  const alexAtLimit = capacityFor(first.tasks).people[0];
  assert.equal(alexAtLimit.free, 0);
  assert.equal(alexAtLimit.overloaded, false);
  const review = db.save({ ...base, title: 'Review', estimate: '2.5', status: 'active' });
  const wrapped = 'Handoff, "notes"\nand checklist';
  const handoff = db.save({ ...base, title: wrapped, assignee: 'Mei', status: 'done', estimate: 5 });
  const next = db.save({ ...base, title: 'Follow-up', week: w51, assignee: 'Sam', estimate: 8 });
  const weekly = () => forWeek(db.read(), w50);
  assert.deepEqual(weekly().map(task => task.title), ['Backlog', 'Review', wrapped]);
  assert.equal(new Set(db.read().map(task => task.id)).size, 4);
  assert.ok(db.read().every(task => typeof task.id === 'string' && task.id.length));

  let summary = capacityFor(weekly());
  assert.equal(summary.load, 26.5);
  assert.equal(summary.capacity, 60);
  assert.deepEqual(summary.people.map(person => person.load), [26.5, 0, 0]);
  assert.deepEqual(summary.people[0], {
    name: 'Alex', load: 26.5, capacity: 24, free: -2.5, overloaded: true, loadText: '26.5', freeText: '-2.5'
  });

  const filters = { search: 'rEv', assignee: 'Alex', status: 'active' };
  assert.deepEqual(matchingTasks(weekly(), filters).map(task => task.id), [review.id]);
  assert.deepEqual(matchingTasks(weekly(), { ...filters, assignee: 'Mei' }), []);
  assert.deepEqual(matchingTasks(weekly(), { ...filters, status: 'done' }), []);
  assert.equal(capacityFor(weekly()).load, 26.5);
  assert.equal(matchingTasks(weekly(), {}).length, 3);

  // Verify the full CSV, including a filtered-out done task and an embedded line break.
  assert.equal(csvForWeek(db.read(), w50), [
    csvHeader, first.id + ',Backlog,Alex,2026-W50,24,planned',
    review.id + ',Review,Alex,2026-W50,2.5,active',
    handoff.id + ',"Handoff, ""notes""\nand checklist",Mei,2026-W50,5,done'
  ].join('\r\n'));
  assert.equal(csvForWeek(db.read(), '2026-W49'), csvHeader);

  const original = db.read().find(task => task.id === review.id);
  const discardedDraft = { ...original, assignee: 'Mei', estimate: 7 };
  assert.notDeepEqual(discardedDraft, original);
  assert.deepEqual(taskStore(storage).read().find(task => task.id === review.id), original);
  db.save({ ...original, assignee: 'Mei' }, review.id);
  summary = capacityFor(weekly());
  assert.deepEqual(summary.people.map(person => person.load), [24, 2.5, 0]);
  assert.equal(summary.load, 26.5);
  assert.deepEqual(weekly().map(task => task.id), [first.id, review.id, handoff.id]);

  db.save({ ...original, assignee: 'Mei', status: 'done' }, review.id);
  assert.equal(capacityFor(weekly()).load, 24);
  db.save({ ...base, week: w51 }, first.id);
  assert.equal(capacityFor(weekly()).load, 0);
  assert.equal(capacityFor(forWeek(db.read(), w51)).load, 32);
  db.remove(first.id);
  const reloaded = taskStore(storage).read();
  assert.deepEqual(reloaded.map(task => task.id), [review.id, handoff.id, next.id]);
  assert.deepEqual(reloaded[0], { ...original, assignee: 'Mei', status: 'done' });
  assert.deepEqual(reloaded.at(-1), { ...next.tasks.at(-1) });
  assert.equal(capacityFor(forWeek(reloaded, w51)).load, 8);
});

test('fractional estimates at the limit and just over it use consistent decimal totals', () => {
  const tasks = Array.from({ length: 15 }, () => ({ ...base, estimate: 1.6 }));
  assert.equal(capacityFor(tasks).people[0].overloaded, false);
  assert.equal(capacityFor(tasks).load, ROSTER.Alex);
  tasks.push({ ...base, estimate: 0.0000012 });
  const atOverload = capacityFor(tasks);
  assert.equal(atOverload.load, 24.0000012);
  assert.equal(atOverload.people[0].free, -0.0000012);
  assert.equal(atOverload.people[0].overloaded, true);
  assert.equal(capacityFor([{ ...base, estimate: 1e-12 }]).load, 1e-12);
});

test('sub-precision estimates affect both individual and team balances', () => {
  const tiny = validateTask({ ...base, estimate: '1e-15' });
  assert.deepEqual(tiny.errors, {});
  const fullTeam = Object.entries(ROSTER).map(([assignee, estimate]) => ({ ...base, assignee, estimate }));
  const summary = capacityFor([...fullTeam, tiny.value]);
  assert.equal(summary.people[0].loadText, '24.000000000000001');
  assert.equal(summary.loadText, '60.000000000000001');
  for (const cell of [summary.people[0], summary]) {
    assert.equal(cell.free, -1e-15);
    assert.equal(cell.freeText, '-1e-15');
    assert.equal(cell.overloaded, true);
  }
  const justUnder = capacityFor([
    { ...base, estimate: 23.999999999999996 }, { ...base, estimate: 3e-15 }
  ]).people[0];
  assert.equal(justUnder.loadText, '23.999999999999999');
  assert.equal(justUnder.free, 1e-15);
  assert.equal(justUnder.overloaded, false);
});

test('CSV preserves plain text, CR, CRLF, comma and quote fields', () => {
  for (const [title, encoded] of [
    ['One', 'One'], ['a,b', '"a,b"'], ['a"b', '"a""b"'],
    ['a\rb', '"a\rb"'], ['a\r\nb', '"a\r\nb"'], ['<b>text</b>', '<b>text</b>']
  ]) {
    assert.equal(csvForWeek([{ id: 'x', ...base, title }], w50),
      csvHeader + '\r\nx,' + encoded + ',Alex,2026-W50,24,planned');
  }
});

test('a CSV reader recovers every field of the selected week', () => {
  // Read quoted fields as a unit, including any commas or line breaks inside.
  const tasks = [
    { id: 'first', ...base, title: 'Scope, "review"\nand revise' },
    { id: 'next', ...base, week: w51 },
    { id: 'last', ...base, assignee: 'Mei', estimate: 2.5, status: 'done' }
  ];
  const csv = csvForWeek(tasks, w50);
  const rows = [[]];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|$)/y;
  while (field.lastIndex < csv.length) {
    const match = field.exec(csv);
    assert.ok(match, 'Invalid CSV field');
    const [, quoted, plain, delimiter] = match;
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (delimiter === '\r\n') rows.push([]);
  }
  assert.deepEqual(rows.shift(), csvHeader.split(','));
  assert.deepEqual(rows, [tasks[0], tasks[2]].map(task => csvHeader.split(',').map(key => String(task[key]))));
});

test('updates read the latest collection and cannot resurrect deleted tasks', () => {
  const storage = memoryStorage();
  const one = taskStore(storage);
  const two = taskStore(storage);
  const a = one.save(base);
  const b = two.save({ ...base, title: 'Second' });
  one.save({ ...base, title: 'Renamed' }, a.id);
  assert.deepEqual(two.read().map(task => task.id), [a.id, b.id]);
  two.remove(a.id);
  assert.throws(() => one.save(base, a.id), /removed/);
  assert.throws(() => one.remove(a.id), /removed/);
  assert.deepEqual(one.read().map(task => task.id), [b.id]);
});

test('invalid drafts, unreadable storage and failed writes preserve saved data', () => {
  const storage = memoryStorage();
  const db = taskStore(storage);
  const { id } = db.save(base);
  const before = storage.getItem(TASK_KEY);
  assert.throws(() => db.save({ ...base, title: ' ' }, id), /title/);
  assert.throws(() => db.save({ ...base, estimate: 81 }), /hours/);
  assert.equal(storage.getItem(TASK_KEY), before);
  const full = taskStore({ ...storage, setItem() { throw new Error('full'); } });
  assert.throws(() => full.save({ ...base, assignee: 'Sam' }, id), /full/);
  assert.throws(() => full.remove(id), /full/);
  assert.equal(storage.getItem(TASK_KEY), before);
  for (const invalid of ['{', '{}', 'null', '[{"id":"x"}]', JSON.stringify([db.read()[0], db.read()[0]])]) {
    storage.setItem(TASK_KEY, invalid);
    assert.throws(() => db.save(base), /preserved/);
    assert.equal(storage.getItem(TASK_KEY), invalid);
    storage.setItem(TASK_KEY, before);
  }
});

test('Node Web Storage persists the real store across fresh processes', t => {
  const dir = mkdtempSync(resolve('.weekcraft-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function run(code) {
    const result = spawnSync(process.execPath,
      ['--localstorage-file=' + join(dir, 'storage'), '--input-type=module', '-e',
        "import { taskStore } from './planner.js'; const db = taskStore(localStorage); " + code],
      { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const saved = run('console.log(JSON.stringify(db.save(' + JSON.stringify(base) + ')))');
  assert.deepEqual(run('console.log(JSON.stringify(db.read()))'), saved.tasks);
  assert.deepEqual(run('console.log(JSON.stringify(db.remove(' + JSON.stringify(saved.id) + ')))'), []);
  assert.deepEqual(run('console.log(JSON.stringify(db.read()))'), []);
});
