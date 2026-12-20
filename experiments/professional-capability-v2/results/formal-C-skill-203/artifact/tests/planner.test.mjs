import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEEK, STORAGE_KEY, capacityFor, filterTasks, shiftWeek, taskStore, tasksInWeek,
  validateTask, weekCsv, weekDates, weekStart,
} from '../planner.js';

const W50 = '2026-W50';
const W51 = '2026-W51';
const draft = (overrides = {}) => ({
  title: 'Review schedule', assignee: 'Alex', week: W50, estimate: 1.5, status: 'planned', ...overrides,
});

// The same string-only storage boundary used by the browser, isolated per test.
function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, String(value)); },
  };
}

function sampleWeek() {
  const store = taskStore(memoryStorage());
  const tasks = [
    draft({ estimate: 18.5, status: 'active' }),
    draft({ title: 'FiNaL, "scope"\nreview', estimate: 7.5 }),
    draft({ assignee: 'Mei', estimate: 20 }),
    draft({ assignee: 'Sam', estimate: 5, status: 'done' }),
    draft({ assignee: 'Sam', estimate: 4, status: 'active', week: W51 }),
  ];
  const saved = tasks.map(task => store.save(task).saved);
  return { store, saved };
}

test('a fresh planner starts empty in week 50 with capacity for the full roster', () => {
  assert.equal(DEFAULT_WEEK, W50);
  assert.deepEqual(taskStore(memoryStorage()).read(), []);
  const summary = capacityFor([]);
  assert.deepEqual(summary.people.map(p => [p.name, p.capacity, p.load, p.overloaded, p.state]), [
    ['Alex', 24, '0', false, '24 h available'],
    ['Mei', 20, '0', false, '20 h available'],
    ['Sam', 16, '0', false, '16 h available'],
  ]);
  assert.equal(summary.load, '0');
  assert.equal(summary.capacity, 60);
});

test('week navigation and validation follow ISO Monday boundaries, including week 53', () => {
  assert.equal(weekStart(W50).toISOString().slice(0, 10), '2026-12-07');
  assert.equal(shiftWeek(W50, 1), W51);
  assert.equal(shiftWeek('2026-W53', 1), '2027-W01');
  assert.equal(shiftWeek('2026-W01', -1), '2025-W52');
  assert.equal(shiftWeek('0001-W01', -1), '0001-W01');
  assert.equal(shiftWeek('9999-W52', 1), '9999-W52');
  assert.equal(weekStart('0001-W01').toISOString().slice(0, 10), '0001-01-01');
  assert.match(weekDates(W50), /December.*7.*13.*2026/);
  assert.match(weekDates('2026-W53'), /December.*2026.*January.*2027/);
  for (const week of ['', '2026-W00', '2025-W53', '2026-W54', '2027-01-01', '2026-W1', '0000-W01']) {
    assert.equal(weekStart(week), null);
    assert.ok(validateTask(draft({ week })).errors.week);
  }
});

test('the submitted title is trimmed before validating its full length', () => {
  for (const title of ['', ' \n\t ', 'x'.repeat(121)]) assert.ok(validateTask(draft({ title })).errors.title);
  const title = '🌱'.repeat(120);
  const result = validateTask(draft({ title: '  ' + title + '\n  ', estimate: '80' }));
  assert.deepEqual(result.errors, {});
  assert.equal(result.task.title, title);
  assert.equal(result.task.estimate, 80);
  assert.equal(validateTask(draft({ title: '  First\nsecond  ' })).task.title, 'First\nsecond');
});

test('validation accepts positive fractional hours and rejects invalid estimates and choices', () => {
  for (const estimate of ['', '  ', null, false, [], 0, '-1', 80.00001, NaN, Infinity, 'five']) {
    assert.ok(validateTask(draft({ estimate })).errors.estimate);
  }
  for (const estimate of [0.000001, '.25', 19.999, '80']) {
    assert.deepEqual(validateTask(draft({ estimate })).errors, {});
  }
  const { errors } = validateTask(draft({ assignee: 'toString', status: 'pending' }));
  assert.deepEqual(Object.keys(errors), ['assignee', 'status']);
});

test('IDs distinguish equal titles and survive edits, moves and storage reloads', () => {
  const storage = memoryStorage();
  const store = taskStore(storage);
  const a = store.save(draft()).saved;
  const b = store.save(draft()).saved;
  assert.ok(a.id);
  assert.notEqual(a.id, b.id);
  const editDraft = { ...b, week: W51, assignee: 'Mei', estimate: 8, status: 'active' };
  assert.deepEqual(taskStore(storage).read(), [a, b]); // Unsubmitted edit.
  const moved = store.save(editDraft, b.id).saved;
  assert.deepEqual(moved, editDraft);
  assert.deepEqual(taskStore(storage).read(), [a, moved]);
  assert.deepEqual(tasksInWeek(store.read(), W50), [a]);
  assert.deepEqual(tasksInWeek(store.read(), W51), [moved]);
  store.remove(a.id);
  assert.deepEqual(taskStore(storage).read(), [moved]);
  assert.throws(() => store.save(draft(), a.id), /was deleted/);
  assert.deepEqual(store.read(), [moved]);
});

test('failed mutations preserve persisted tasks, including other weeks', () => {
  const storage = memoryStorage();
  const store = taskStore(storage);
  const original = store.save(draft({ week: W51 })).saved;
  for (const invalid of [{ title: '  ' }, { estimate: 0 }, { title: 'x'.repeat(121) }, { estimate: 81 }]) {
    assert.throws(() => store.save(draft(invalid)));
    assert.throws(() => store.save(draft(invalid), original.id));
  }
  storage.setItem = () => { throw new Error('Storage quota exceeded'); };
  assert.throws(() => store.save(draft(), original.id), /quota/);
  assert.throws(() => store.remove(original.id), /quota/);
  assert.deepEqual(store.read(), [original]);
});

test('a store re-reads saved changes and refuses to overwrite unreadable records', () => {
  const storage = memoryStorage();
  const first = taskStore(storage);
  const second = taskStore(storage);
  const a = first.save(draft()).saved;
  const b = second.save(draft({ week: W51 })).saved;
  first.remove(a.id);
  assert.deepEqual(second.read(), [b]);
  for (const invalid of ['{', '{}', JSON.stringify([{}]), JSON.stringify([b, b])]) {
    storage.setItem(STORAGE_KEY, invalid);
    assert.throws(() => first.save(draft()));
    assert.equal(storage.getItem(STORAGE_KEY), invalid);
  }
});

test('weekly capacity, filtered views and export use the intended scopes', () => {
  const { store, saved } = sampleWeek();
  const all = store.read();
  const selected = tasksInWeek(all, W50);
  const summary = capacityFor(selected);
  assert.deepEqual(summary.people.map(p => [p.load, p.capacity, p.overloaded, p.state]), [
    ['26', 24, true, '2 h over capacity'],
    ['20', 20, false, 'At capacity'],
    ['0', 16, false, '16 h available'],
  ]);
  assert.equal(summary.load, '46');
  const filters = { search: 'final', assignee: 'Alex', status: 'planned' };
  assert.deepEqual(filterTasks(selected, filters), [saved[1]]);
  assert.deepEqual(filterTasks(selected, { ...filters, status: 'active' }), []);
  assert.deepEqual(filterTasks(selected, { ...filters, assignee: 'Mei' }), []);
  assert.deepEqual(filterTasks(selected), saved.slice(0, 4));
  assert.deepEqual(capacityFor(selected), summary);
  const updated = store.save({ ...saved[1], status: 'done' }, saved[1].id).records;
  const after = capacityFor(tasksInWeek(updated, W50));
  assert.equal(after.people[0].load, '18.5');
  assert.equal(after.load, '38.5');
  const next = capacityFor(tasksInWeek(updated, W51));
  assert.equal(next.people[2].load, '4');
  assert.equal(next.load, '4');
  assert.equal(next.capacity, 60);
});

test('decimal hours add exactly at and immediately above the limit', () => {
  const input = [draft({ estimate: 23.7 }), draft({ estimate: .1 }), draft({ estimate: .2 })];
  assert.equal(capacityFor(input).people[0].state, 'At capacity');
  input.push(draft({ estimate: 1e-7 }));
  assert.equal(capacityFor(input).load, '24.0000001');
  assert.equal(capacityFor(input).people[0].state, '0.0000001 h over capacity');
  const smallest = capacityFor([draft({ estimate: 1e-8, assignee: 'Sam' })]);
  assert.equal(smallest.people[2].state, '15.99999999 h available');
});

test('CSV matches RFC4180 fixtures including quote, comma, CR, LF and multiline titles', () => {
  const { store, saved } = sampleWeek();
  const header = 'id,title,assignee,week,estimate,status\r\n';
  const expected = header +
    saved[0].id + ',Review schedule,Alex,2026-W50,18.5,active\r\n' +
    saved[1].id + ',"FiNaL, ""scope""\nreview",Alex,2026-W50,7.5,planned\r\n' +
    saved[2].id + ',Review schedule,Mei,2026-W50,20,planned\r\n' +
    saved[3].id + ',Review schedule,Sam,2026-W50,5,done\r\n';
  assert.equal(weekCsv(store.read(), W50), expected);
  assert.equal(weekCsv(store.read(), '2026-W52'), header);
  assert.equal(weekCsv(store.read(), W51), header + saved[4].id + ',Review schedule,Sam,2026-W51,4,active\r\n');
  const cr = draft({ id: 'a', title: 'line\rbreak\r\nagain' });
  assert.equal(weekCsv([cr], W50), header + 'a,"line\rbreak\r\nagain",Alex,2026-W50,1.5,planned\r\n');
});
