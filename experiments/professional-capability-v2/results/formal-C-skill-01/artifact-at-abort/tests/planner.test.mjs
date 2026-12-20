import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEEK, STORAGE_KEY, ROSTER, changeTask, filterTasks, forWeek, readTasks,
  shiftWeek, validateTask, weekRange, weekStart, weeklyCSV, weeklyCapacity,
} from '../planner.js';

const input = { title: 'Review draft', assignee: 'Alex', estimate: '1.5', week: DEFAULT_WEEK, status: 'planned' };
const task = (id, fields = {}) => ({ id, ...input, estimate: 1.5, ...fields });
const fixture = [
  task('a', { title: 'Prepare brief', estimate: 24 }),
  task('b', { title: 'Check layout', estimate: 0.5, status: 'active' }),
  task('c', { title: 'Review copy', estimate: 8, assignee: 'Mei', status: 'done' }),
  task('d', { title: 'Review proof', estimate: 16, assignee: 'Sam', status: 'active' }),
  task('e', { title: 'Review next week', estimate: 6, assignee: 'Mei', week: '2026-W51' }),
];
const storage = () => {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};

test('defaults are the contracted week, empty collection and fixed roster', () => {
  assert.equal(DEFAULT_WEEK, '2026-W50');
  assert.deepEqual(readTasks(storage()), []);
  assert.deepEqual(ROSTER, { Alex: 24, Mei: 20, Sam: 16 });
  assert.deepEqual(weeklyCapacity([]).people.map(p => [p.load, p.balance, p.overloaded]),
    [['0', '24', false], ['0', '20', false], ['0', '16', false]]);
});

test('titles trim only their edges and estimates normalize to numbers', () => {
  const title = 'A "proposal", revised\nfor the team';
  assert.deepEqual(validateTask({ ...input, title: '  ' + title + '\n' }), { ...input, title, estimate: 1.5 });
  assert.equal(validateTask({ ...input, title: ' ' + 'x'.repeat(120) + ' ', estimate: '80' }).estimate, 80);
  for (const estimate of [0.00001, '2e-4', '.5', 80]) {
    assert.equal(validateTask({ ...input, estimate }).estimate, Number(estimate));
  }
});

test('invalid drafts identify the field that needs attention', () => {
  const invalid = {
    title: ['', ' \t\n', 'x'.repeat(121)],
    estimate: ['', ' ', null, true, 0, -1, 80.0001, Infinity, NaN, '12 hours', '0x7f'],
    assignee: ['all', 'alex', 'toString'], week: ['', '2026-W00', '2027-W53', 'W50'],
    status: ['all', 'Done', 'completed'],
  };
  for (const [field, values] of Object.entries(invalid)) {
    for (const value of values) assert.throws(() => validateTask({ ...input, [field]: value }), { field });
  }
});

test('ISO weeks use the week-year across calendar boundaries and validate week 53', () => {
  assert.equal(weekStart('2026-W50').toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(weekStart('2026-W01').toISOString(), '2025-12-29T00:00:00.000Z');
  assert.equal(shiftWeek('2026-W53', 1), '2027-W01');
  assert.equal(shiftWeek('2026-W01', -1), '2025-W52');
  assert.equal(shiftWeek('0001-W01', -1), '0001-W01');
  assert.match(weekRange(DEFAULT_WEEK), /December 7.+13, 2026/);
  for (const bad of ['2025-W53', '0000-W01', '2026-W54', '2026-W5']) assert.equal(weekStart(bad), null);
});

test('non-done weekly hours determine overload and the team total', () => {
  const current = forWeek(fixture, DEFAULT_WEEK);
  const { people, load, capacity } = weeklyCapacity(current);
  assert.deepEqual(people.map(p => [p.name, p.capacity, p.load, p.balance, p.overloaded]), [
    ['Alex', 24, '24.5', '-0.5', true], ['Mei', 20, '0', '20', false], ['Sam', 16, '16', '0', false],
  ]);
  assert.deepEqual([load, capacity], ['40.5', 60]);
  assert.equal(weeklyCapacity(forWeek(fixture, '2026-W51')).load, '6');
});

test('fractional hours sum without rounding away small overloads or spare capacity', () => {
  const values = [23.7, 0.1, 0.2].map((estimate, i) => task(String(i), { estimate }));
  assert.deepEqual(weeklyCapacity(values).people[0], { name: 'Alex', load: '24', capacity: 24, balance: '0', overloaded: false });
  values.push(task('tiny', { estimate: 1e-12 }));
  assert.equal(weeklyCapacity(values).people[0].balance, '-0.000000000001');
  assert.equal(weeklyCapacity([task('x', { estimate: 0.01 })]).people[0].balance, '23.99');
});

test('list filtering intersects all three controls without changing the weekly source', () => {
  const current = forWeek(fixture, DEFAULT_WEEK);
  const filters = { search: 'rEvIeW', assignee: 'Mei', status: 'done' };
  assert.deepEqual(filterTasks(current, filters).map(t => t.id), ['c']);
  assert.deepEqual(filterTasks(current, { ...filters, status: 'active' }), []);
  assert.deepEqual(filterTasks(current), current);
  assert.equal(weeklyCapacity(current).load, '40.5');
  assert.equal(weeklyCSV(fixture, DEFAULT_WEEK).split('\r\n').length, 5);
});

test('CSV has the exact header, RFC4180 escaping and all weekly statuses', () => {
  const header = 'id,title,assignee,week,estimate,status';
  assert.equal(weeklyCSV([], DEFAULT_WEEK), header);
  assert.equal(weeklyCSV([
    task('1', { title: 'Review, "v2"\nline\rend', status: 'done' }), fixture[4], task('2'),
  ], DEFAULT_WEEK), header + '\r\n1,"Review, ""v2""\nline\rend",Alex,2026-W50,1.5,done\r\n2,Review draft,Alex,2026-W50,1.5,planned');
});

test('duplicate titles have distinct persistent IDs; moving and deleting target only the intended ID', () => {
  const db = storage();
  changeTask(db, { action: 'add', input });
  const originals = changeTask(db, { action: 'add', input });
  const [first, second] = originals.map(t => t.id);
  assert.ok(first && second && first !== second);
  assert.deepEqual(readTasks(db), originals);
  changeTask(db, { action: 'edit', id: second, input: { ...input, assignee: 'Mei', week: '2026-W51' } });
  assert.equal(weeklyCapacity(forWeek(readTasks(db), DEFAULT_WEEK)).load, '1.5');
  changeTask(db, { action: 'delete', id: first });
  assert.deepEqual(readTasks(db), [{ id: second, ...input, assignee: 'Mei', week: '2026-W51', estimate: 1.5 }]);
  assert.throws(() => changeTask(db, { action: 'edit', id: first, input }), /deleted/);
});

test('validation, unreadable storage and write failures preserve saved records', () => {
  const db = storage();
  const saved = changeTask(db, { action: 'add', input });
  const edit = { action: 'edit', id: saved[0].id, input: { ...input, title: 'Changed' } };
  assert.throws(() => changeTask(db, { ...edit, input: { ...input, estimate: 0 } }));
  assert.throws(() => changeTask({ ...db, setItem() { throw new Error('storage full'); } }, edit), /storage full/);
  assert.deepEqual(readTasks(db), saved);
  for (const corrupt of ['{', 'null', JSON.stringify([saved[0], saved[0]])]) {
    db.setItem(STORAGE_KEY, corrupt);
    assert.throws(() => changeTask(db, { action: 'add', input }), /could not be read/);
    assert.equal(db.getItem(STORAGE_KEY), corrupt);
  }
});
