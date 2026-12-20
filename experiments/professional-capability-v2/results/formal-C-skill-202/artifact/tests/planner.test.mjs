import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEEK, FieldError, ROSTER, exportWeek, filterTasks, shiftWeek, summarizeCapacity, tasksInWeek,
  validateTask, weekDates, weekStart,
} from '../planner.js';

const draft = { title: '  Design review  ', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '0.25', status: 'planned' };
const otherWeek = '2026-W51';
const task = (id, title, assignee, estimate, status, week = DEFAULT_WEEK) =>
  ({ id, title, assignee, week, estimate, status });
const work = [
  task('one', 'Product review', 'Alex', 20, 'planned'),
  task('two', 'PRODUCT sync', 'Alex', 6, 'active'),
  task('three', 'Design review', 'Alex', 8, 'done'),
  task('four', 'Product review', 'Mei', 20, 'planned'),
  task('five', 'Product review', 'Sam', 3.25, 'active', otherWeek),
];

test('validation normalizes the title and stores a finite number', () => {
  assert.deepEqual(validateTask(draft), { ...draft, title: 'Design review', estimate: 0.25 });
  for (const value of [0.001, 80, '1e-7', '80.000']) {
    assert.equal(validateTask({ ...draft, estimate: value }).estimate, Number(value));
  }
  assert.equal(validateTask({ ...draft, title: 'x'.repeat(120) }).title.length, 120);
  assert.equal(validateTask({ ...draft, title: '  A\nB  ' }).title, 'A\nB');
  assert.equal(validateTask({ ...draft, title: '🟣'.repeat(120) }).title, '🟣'.repeat(120));
});

test('invalid input identifies the field and leaves the draft intact', () => {
  const invalid = {
    title: ['', ' \n  ', 'x'.repeat(121), null],
    estimate: ['', '  ', 0, -1, 80.0001, 'eight', NaN, Infinity, -Infinity, true, undefined],
    assignee: ['Taylor', 'toString', ['Alex']], status: ['closed', 'Done'],
    week: ['2026-12-07', '', '2025-W53', [DEFAULT_WEEK]],
  };
  for (const [field, values] of Object.entries(invalid)) {
    for (const value of values) {
      const input = Object.freeze({ ...draft, [field]: value });
      assert.throws(() => validateTask(input), error => error instanceof FieldError && error.field === field && Boolean(error.message));
    }
  }
});

test('ISO weeks use Monday starts, real week 53s and correct year crossings', () => {
  assert.equal(weekStart(DEFAULT_WEEK).toISOString().slice(0, 10), '2026-12-07');
  assert.match(weekDates(DEFAULT_WEEK), /December 7.*13, 2026/);
  assert.equal(weekStart('2026-W53').toISOString().slice(0, 10), '2026-12-28');
  for (const invalid of ['2026-W00', '2026-W54', '2025-W53', '0000-W01', '2026-W1', '2026-W50 ']) {
    assert.equal(weekStart(invalid), null);
  }
  assert.equal(shiftWeek('2026-W53', 1), '2027-W01');
  assert.equal(shiftWeek('2025-W01', -1), '2024-W52');
  assert.equal(shiftWeek('0001-W01', -1), null);
  assert.equal(shiftWeek('9999-W52', 1), null);
});

test('empty capacity includes the whole roster and 60 team hours', () => {
  const { people, team } = summarizeCapacity([]);
  assert.deepEqual(people, Object.entries(ROSTER).map(([name, capacity]) => ({
    name, capacity, load: '0', balance: String(capacity), overloaded: false,
  })));
  assert.deepEqual(team, { load: '0', capacity: 60 });
});

test('weekly loads exclude done tasks and ignore display filters', () => {
  const weekly = tasksInWeek(work, DEFAULT_WEEK);
  const { people, team } = summarizeCapacity(weekly);
  assert.deepEqual(people.map(p => [p.load, p.balance, p.overloaded]),
    [['26', '-2', true], ['20', '0', false], ['0', '16', false]]);
  assert.deepEqual(team, { load: '46', capacity: 60 });
  const rows = filterTasks(weekly, { search: ' PrOdUcT ', assignee: 'Alex', status: 'active' });
  assert.deepEqual(rows.map(t => t.id), ['two']);
  assert.deepEqual(filterTasks(weekly, { search: 'missing' }), []);
  assert.equal(filterTasks(weekly).length, 4);
  assert.deepEqual(summarizeCapacity(weekly), { people, team });
  const updated = weekly.map(t => t.id === 'two' ? { ...t, status: 'done' } : t);
  assert.equal(summarizeCapacity(updated).people[0].load, '20');
  assert.equal(summarizeCapacity(updated).team.load, '40');
  assert.equal(summarizeCapacity(tasksInWeek(work, otherWeek)).team.load, '3.25');
});

test('decimal loads preserve equality, real overloads, and tiny estimates', () => {
  const tasks = Array.from({ length: 240 }, () => ({ ...work[0], estimate: 0.1 }));
  const exact = summarizeCapacity(tasks);
  assert.equal(exact.people[0].balance, '0');
  assert.equal(exact.people[0].overloaded, false);
  tasks.push({ ...work[0], estimate: 1e-7 });
  const over = summarizeCapacity(tasks);
  assert.equal(over.team.load, '24.0000001');
  assert.equal(over.people[0].balance, '-0.0000001');
  assert.equal(over.people[0].overloaded, true);
  assert.equal(summarizeCapacity([{ ...work[0], estimate: 1e-8 }]).team.load, '0.00000001');
});

// Independent CSV reader for checking the record boundaries and field contents.
function readCsv(source) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && char === ',') {
      row.push(cell);
      cell = '';
    } else if (!quoted && char === '\r' && source[i + 1] === '\n') {
      rows.push([...row, cell]);
      row = []; cell = ''; i++;
    } else cell += char;
  }
  assert.equal(quoted, false);
  return [...rows, [...row, cell]];
}

test('CSV exports the complete selected week with exact headers and RFC4180 quoting', () => {
  const tasks = [...work, task('six', 'Meet, "Mei"\n東京\r\nDesign', 'Sam', 1.125, 'done')];
  const selected = tasksInWeek(tasks, DEFAULT_WEEK);
  assert.deepEqual(filterTasks(selected, { search: 'sync' }).map(t => t.id), ['two']);
  const csv = exportWeek(tasks, DEFAULT_WEEK);
  const header = 'id,title,assignee,week,estimate,status';
  assert.equal(csv.filename, 'weekcraft-2026-W50.csv');
  assert.ok(csv.contents.startsWith(header + '\r\n'));
  assert.ok(csv.contents.includes('"Meet, ""Mei""\n東京\r\nDesign"'));
  assert.deepEqual(readCsv(csv.contents), [
    header.split(','), ...selected.map(t => header.split(',').map(k => String(t[k]))),
  ]);
  assert.equal(exportWeek(tasks, '2026-W49').contents, header);
});
