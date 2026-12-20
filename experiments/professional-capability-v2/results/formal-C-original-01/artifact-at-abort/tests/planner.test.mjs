import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEEK, TASK_KEY, weekStart, adjacentWeek, validateTask, saveTask, deleteTask,
  readTasks, commitTasks, weeklyTasks, filterTasks, capacityForWeek, csvForWeek,
} from '../planner.js';

const initial = { title: 'Plan pilot', assignee: 'Alex', week: DEFAULT_WEEK, estimate: 8, status: 'planned' };
const task = (values = {}) => ({ ...initial, ...values });

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

test('trim title edges and preserve punctuation, internal whitespace, and newlines', () => {
  const title = '  Prepare, "review"\nthen file  ';
  assert.equal(validateTask(task({ title })).task.title, title.trim());
  for (const title of ['', '  \n  ', 'x'.repeat(121)]) {
    assert.equal(validateTask(task({ title })).field, 'title');
  }
  for (const title of ['a', 'x'.repeat(120), '😃'.repeat(120)]) {
    assert.equal(validateTask(task({ title })).task.title, title);
  }
});

test('require a finite positive hour estimate up to and including 80', () => {
  for (const estimate of ['', '   ', 0, '-1', 80.000001, NaN, Infinity, '1h', false, null, undefined]) {
    assert.equal(validateTask(task({ estimate })).field, 'estimate', String(estimate));
  }
  for (const estimate of ['.1', 1e-8, '2.75', 80]) {
    assert.equal(validateTask(task({ estimate })).task.estimate, Number(estimate));
  }
});

test('validate the roster, status, and ISO week', () => {
  for (const [field, value] of [['assignee', 'Taylor'], ['assignee', 'constructor'], ['status', 'complete'], ['week', '2025-W53']]) {
    assert.equal(validateTask(task({ [field]: value })).field, field);
  }
  assert.equal(weekStart('2026-W50').toISOString().slice(0, 10), '2026-12-07');
  assert.equal(weekStart('2020-W01').toISOString().slice(0, 10), '2019-12-30');
  for (const week of ['2026-W00', '2026-W54', '2025-W53', '2026-W5', '0000-W01', '', null]) {
    assert.equal(weekStart(week), null);
  }
  assert.equal(adjacentWeek('2026-W53', 1), '2027-W01');
  assert.equal(adjacentWeek('2027-W01', -1), '2026-W53');
  assert.equal(adjacentWeek('0001-W01', -1), null);
});

test('empty storage, unique IDs for duplicate titles, stable ID for edits across weeks and reloads', () => {
  const store = memoryStorage();
  assert.deepEqual(readTasks(store), []);
  const add = values => commitTasks(store, records => saveTask(records, task(values)));
  const first = add({})[0];
  const second = add({ week: '2026-W51', assignee: 'Mei' })[1];
  assert.ok(first.id);
  assert.notEqual(first.id, second.id);
  const updated = commitTasks(store, records => saveTask(records, { ...first, estimate: 5, week: '2026-W51', assignee: 'Sam' }, first.id));
  assert.deepEqual(updated.map(t => t.id), [first.id, second.id]);
  assert.deepEqual(updated[1], second);
  assert.equal(readTasks(store)[0].assignee, 'Sam');
  commitTasks(store, records => deleteTask(records, first.id));
  assert.deepEqual(readTasks(store), [second]);
  assert.throws(() => commitTasks(store, records => saveTask(records, first, first.id)), /deleted/);
  assert.deepEqual(readTasks(store), [second]);
});

test('storage and validation failures preserve previously committed records', () => {
  const store = memoryStorage();
  const saved = commitTasks(store, records => saveTask(records, initial));
  assert.throws(() => commitTasks(store, records => saveTask(records, task({ estimate: 0 }))), /hours/);
  assert.deepEqual(readTasks(store), saved);
  const failing = { ...store, setItem: () => { throw new Error('quota'); } };
  assert.throws(() => commitTasks(failing, () => []), /quota/);
  assert.deepEqual(readTasks(store), saved);
  for (const raw of ['{', '{}', '[null]', JSON.stringify([...saved, ...saved])]) {
    store.setItem(TASK_KEY, raw);
    assert.throws(() => commitTasks(store, records => saveTask(records, initial)));
    assert.equal(store.getItem(TASK_KEY), raw);
  }
});

test('week and combined filters use the full collection without altering it', () => {
  const records = [
    task({ id: 'a', title: 'Audit timeline' }),
    task({ id: 'b', title: 'Audit copy', assignee: 'Mei', status: 'active' }),
    task({ id: 'c', title: 'Audit budget', assignee: 'Mei', status: 'done' }),
    task({ id: 'd', title: 'Audit pilot', assignee: 'Mei', week: '2026-W51', status: 'active' }),
  ];
  const week = weeklyTasks(records, DEFAULT_WEEK);
  const matches = filterTasks(week, { search: '  AuDiT  ', assignee: 'Mei', status: 'active' });
  assert.deepEqual(matches.map(row => row.id), ['b']);
  assert.equal(filterTasks(week, { search: 'zzz', assignee: 'all', status: 'all' }).length, 0);
  assert.equal(week.length, 3);
  assert.equal(records.length, 4);
  assert.equal(capacityForWeek(week).load, '16');
});

test('weekly capacity accounts for exact capacity, overload, done work, and other weeks', () => {
  const week = [task({ estimate: 24 })];
  assert.equal(capacityForWeek(week).people[0].state, 'At capacity');
  week.push(task({ estimate: 0.5, status: 'active' }), task({ estimate: 5, status: 'done' }),
    task({ assignee: 'Mei', estimate: 7.5, status: 'active' }),
    task({ week: '2026-W51', assignee: 'Sam', estimate: 80 }));
  const { load, capacity, people } = capacityForWeek(weeklyTasks(week, DEFAULT_WEEK));
  assert.equal(load, '32');
  assert.equal(capacity, 60);
  assert.deepEqual(people.map(p => [p.name, p.load, p.capacity, p.state, p.overloaded]), [
    ['Alex', '24.5', 24, 'Overloaded by 0.5 h', true],
    ['Mei', '7.5', 20, '12.5 h available', false],
    ['Sam', '0', 16, '16 h available', false],
  ]);
});

test('fractional estimates accumulate as decimal hours, including scientific notation', () => {
  const week = [0.1, 0.2, 23.7].map(estimate => task({ estimate }));
  assert.equal(capacityForWeek(week).people[0].state, 'At capacity');
  week.push(task({ estimate: 1e-7 }));
  assert.equal(capacityForWeek(week).load, '24.0000001');
  assert.equal(capacityForWeek(week).people[0].state, 'Overloaded by 0.0000001 h');
});

// Independent CSV reader to verify embedded quotes, newlines, and record boundaries.
function parseCsv(csv) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let at = 0; at < csv.length; at++) {
    const c = csv[at];
    if (c === '"') {
      if (quoted && csv[at + 1] === '"') { field += '"'; at++; }
      else quoted = !quoted;
    } else if (!quoted && c === ',') {
      row.push(field);
      field = '';
    } else if (!quoted && c === '\r') {
      assert.equal(csv[++at], '\n');
      rows.push([...row, field]);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  assert.equal(quoted, false);
  assert.equal(field, '');
  assert.deepEqual(row, []);
  return rows;
}

test('CSV round-trips the complete selected week with CRLF and the exact column order', () => {
  const tasks = [
    task({ id: '1', title: 'Draft "hello",\nreview\r\nagain', status: 'active', estimate: 2.5 }),
    task({ id: '2', title: 'Ship', assignee: 'Sam', status: 'done' }),
    task({ id: '3', week: '2026-W51' }),
  ];
  const week = weeklyTasks(tasks, DEFAULT_WEEK);
  const columns = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];
  const csv = csvForWeek(week);
  assert.ok(csv.startsWith(columns.join(',') + '\r\n'));
  assert.ok(csv.includes('"Draft ""hello"",\nreview\r\nagain"'));
  assert.deepEqual(parseCsv(csv), [columns, ...week.map(t => columns.map(k => String(t[k])))]);
  assert.equal(csvForWeek([]), 'id,title,assignee,week,estimate,status\r\n');
});
