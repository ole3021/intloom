import assert from 'node:assert/strict';
import test from 'node:test';
import { Desk, FieldError, STORAGE_KEY, capacityFor, csvFor, followingWeek, tasksInWeek, visibleTasks, weekStart, withDeskLock } from '../desk.js';

function workspace() {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value))
  };
  return { desk: new Desk(storage), storage };
}

const draft = { title: 'Check transcript', assignee: 'Alex', week: '2026-W50', estimate: '2.5', status: 'planned' };
const selected = desk => tasksInWeek(desk.state.tasks, desk.state.selectedWeek);

test('fresh desk opens empty at week 50, with the fixed studio allowances', () => {
  const { desk } = workspace();
  assert.deepEqual(desk.state, { selectedWeek: '2026-W50', tasks: [] });
  assert.deepEqual(capacityFor(selected(desk)), {
    people: [
      { name: 'Alex', capacity: 24, load: 0, overloaded: false },
      { name: 'Mei', capacity: 20, load: 0, overloaded: false },
      { name: 'Sam', capacity: 16, load: 0, overloaded: false }
    ], load: 0, capacity: 60
  });
});

test('validate before writing and identify the field that needs correction', () => {
  const { desk, storage } = workspace();
  const saved = desk.save({ ...draft, title: 'x'.repeat(120), estimate: 80 });
  const before = storage.getItem(STORAGE_KEY);
  const cases = {
    title: ['', ' \n\t ', 'x'.repeat(121)],
    estimate: ['', ' ', 0, -0.1, 80.001, 'abc', NaN, Infinity, true, null],
    week: ['', '2025-W53', '2026-W54', '2026-W00', '2026-50', '0000-W01'],
    assignee: ['all', 'Lee', 'toString'],
    status: ['all', 'working']
  };
  for (const [field, invalidValues] of Object.entries(cases)) {
    for (const value of invalidValues) {
      assert.throws(() => desk.save({ ...draft, [field]: value }, saved.id), error =>
        error instanceof FieldError && error.field === field && error.message.length > 0);
      assert.equal(storage.getItem(STORAGE_KEY), before);
      assert.deepEqual(selected(desk), [saved]);
    }
  }
});

test('an invalid estimate releases the native write lock for a corrected save', { timeout: 2000 }, async () => {
  const { desk, storage } = workspace();
  const input = { ...draft, estimate: '0' };
  await assert.rejects(withDeskLock(() => desk.save(input)),
    error => error instanceof FieldError && error.field === 'estimate');
  assert.equal(storage.getItem(STORAGE_KEY), null);
  const { held } = await navigator.locks.query();
  assert.ok(!held.some(lock => lock.name === STORAGE_KEY), 'The failed save must release the desk lock.');

  input.estimate = '3.5';
  const saved = await withDeskLock(() => desk.save(input));
  assert.equal(saved.estimate, 3.5);
  assert.deepEqual(new Desk(storage).state.tasks, [saved]);
});

test('create, rename, reassign, reschedule, reload and delete by stable ID', () => {
  const { desk, storage } = workspace();
  const first = desk.save({ ...draft, title: ' \n Check transcript  ' });
  const other = desk.save(draft);
  assert.equal(first.title, draft.title);
  assert.equal(first.estimate, 2.5);
  assert.notEqual(first.id, other.id);
  const changed = desk.save({
    ...first, title: 'Source interview', assignee: 'Mei', estimate: '4.25', week: '2026-W51', status: 'active'
  }, first.id);
  assert.equal(changed.id, first.id);
  assert.deepEqual(selected(desk), [other]);
  desk.selectWeek(changed.week);
  const reopened = new Desk(storage);
  assert.deepEqual(selected(reopened), [changed]);
  assert.equal(capacityFor(selected(reopened)).load, 4.25);
  reopened.remove(first.id);
  assert.deepEqual(new Desk(storage).state, { selectedWeek: '2026-W51', tasks: [other] });
});

test('all three display filters combine, separate from weekly capacity and export', () => {
  const { desk } = workspace();
  const brief = desk.save({ ...draft, title: 'Interview brief', estimate: 20 });
  const call = desk.save({ ...draft, title: 'Interview follow-up', estimate: 4, status: 'active' });
  desk.save({ ...draft, title: 'Interview notes', status: 'done', estimate: 6 });
  desk.save({ ...draft, title: 'Interview prep', assignee: 'Mei', week: '2026-W51', estimate: 8 });
  const tasks = selected(desk);
  const filters = { search: 'iNtERvIeW', assignee: 'Alex', status: 'active' };
  assert.deepEqual(visibleTasks(tasks, filters), [call]);
  assert.deepEqual(visibleTasks(tasks, { ...filters, assignee: 'Mei' }), []);
  assert.deepEqual(visibleTasks(tasks), tasks);
  assert.equal(csvFor(tasks).split('\r\n').length, 4);
  function expectCapacity(load, overloaded) {
    const summary = capacityFor(selected(desk));
    assert.deepEqual(summary.people.map(({ load, overloaded }) => [load, overloaded]),
      [[load, overloaded], [0, false], [0, false]]);
    assert.equal(summary.load, load);
    assert.equal(summary.capacity, 60);
  }
  expectCapacity(24, false);
  desk.save({ ...call, estimate: 4.5 }, call.id);
  expectCapacity(24.5, true);
  desk.save({ ...call, estimate: 4.5, status: 'done' }, call.id);
  expectCapacity(brief.estimate, false);
});

test('decimal bookings that exactly fill a week do not trigger overload', () => {
  const estimates = [23.4, 0.3, 0.2, 0.1];
  const summary = capacityFor(estimates.map(estimate => ({ ...draft, estimate })));
  assert.equal(summary.load, 24);
  assert.equal(summary.people[0].overloaded, false);
});

test('CSV quotes embedded quotes, commas and newlines and exports a header for an empty week', () => {
  const { desk } = workspace();
  const title = 'Verify "Night Shift", part I\nInterview notes';
  const item = desk.save({ ...draft, title, status: 'done' });
  const next = desk.save({ ...draft, assignee: 'Sam', estimate: 5 });
  desk.save({ ...draft, week: '2026-W51' });
  const header = 'id,title,assignee,week,estimate,status';
  assert.equal(csvFor([]), header);
  assert.equal(csvFor(selected(desk)), [
    header,
    item.id + ',"Verify ""Night Shift"", part I\nInterview notes",Alex,2026-W50,2.5,done',
    next.id + ',Check transcript,Sam,2026-W50,5,planned'
  ].join('\r\n'));
});

test('ISO Monday and next-week calculation cover 52- and 53-week year boundaries', () => {
  for (const [source, monday, target] of [
    ['2026-W50', '2026-12-07', '2026-W51'],
    ['2025-W52', '2025-12-22', '2026-W01'],
    ['2026-W01', '2025-12-29', '2026-W02'],
    ['2026-W52', '2026-12-21', '2026-W53'],
    ['2026-W53', '2026-12-28', '2027-W01'],
    ['2020-W53', '2020-12-28', '2021-W01'],
    ['0099-W53', '0099-12-28', '0100-W01']
  ]) {
    assert.equal(weekStart(source).toISOString().slice(0, 10), monday);
    assert.equal(followingWeek(source), target);
    assert.equal(weekStart(target) - weekStart(source), 7 * 86400000);
  }
  assert.throws(() => followingWeek('2027-W53'));
});

test('duplicate the whole source, append to target, reopen and duplicate the new week again', () => {
  const { desk, storage } = workspace();
  desk.selectWeek('2026-W53');
  const source = ['planned', 'active', 'done'].map((status, index) => desk.save({
    ...draft, title: 'Fact-check', week: '2026-W53', status, assignee: ['Alex', 'Mei', 'Sam'][index], estimate: index + 0.5
  }));
  const existing = desk.save({ ...draft, title: 'Year in review', week: '2027-W01', status: 'done' });
  desk.save({ ...draft, title: 'Archive index' });
  const originals = structuredClone(desk.state.tasks);
  desk.filters = { search: 'FACT', status: 'done', assignee: 'Sam' };
  assert.deepEqual(visibleTasks(selected(desk), desk.filters), [source[2]]);
  assert.equal(desk.duplicate(), 3);
  assert.equal(desk.state.selectedWeek, '2027-W01');
  assert.deepEqual(desk.state.tasks.slice(0, originals.length), originals);
  const target = selected(desk);
  assert.deepEqual(desk.filters, { search: '', status: 'all', assignee: 'all' });
  assert.deepEqual(visibleTasks(target, desk.filters), target);
  assert.equal(target.length, 4);
  assert.deepEqual(target[0], existing);

  function checkCopies(inputs, copies, week) {
    assert.equal(copies.length, inputs.length);
    inputs.forEach((original, index) => {
      const copy = copies[index];
      assert.ok(copy.id);
      assert.notEqual(copy.id, original.id);
      assert.deepEqual(copy, { ...original, id: copy.id, week, status: 'planned' });
    });
  }
  checkCopies(source, target.slice(1), '2027-W01');
  const reopened = new Desk(storage);
  assert.deepEqual(reopened.state, desk.state);
  assert.equal(capacityFor(selected(reopened)).load, 4.5);
  assert.equal(reopened.duplicate(), 4);
  checkCopies(target, selected(reopened), '2027-W02');
  assert.deepEqual(reopened.state.tasks.slice(0, desk.state.tasks.length), desk.state.tasks);
  assert.equal(new Set(reopened.state.tasks.map(task => task.id)).size, reopened.state.tasks.length);
  assert.deepEqual(new Desk(storage).state, reopened.state);
});

test('copying zero assignments navigates into an occupied week and preserves every record', () => {
  const { desk, storage } = workspace();
  desk.selectWeek('2025-W52');
  const alreadyThere = desk.save({ ...draft, title: 'Interview schedule', week: '2026-W01', status: 'active' });
  desk.save(draft);
  const before = structuredClone(desk.state.tasks);
  desk.filters = { search: 'Archive', assignee: 'Sam', status: 'done' };
  assert.equal(desk.duplicate(), 0);
  assert.deepEqual(visibleTasks(selected(desk), desk.filters), [alreadyThere]);
  assert.deepEqual(desk.state.tasks, before);
  assert.equal(desk.state.selectedWeek, '2026-W01');
  assert.deepEqual(selected(new Desk(storage)), [alreadyThere]);
});

test('a failed storage write leaves both the records and the selection intact; retry copies once', () => {
  const { desk, storage } = workspace();
  const item = desk.save(draft);
  const before = structuredClone(desk.state);
  desk.filters = { search: 'Check', assignee: 'Alex', status: 'planned' };
  const setItem = storage.setItem;
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  for (const write of [() => desk.duplicate(), () => desk.remove(item.id), () => desk.selectWeek('2027-W01'), () => desk.save(draft)]) {
    assert.throws(write, /Could not save/);
    assert.deepEqual(desk.state, before);
    assert.deepEqual(desk.filters, { search: 'Check', assignee: 'Alex', status: 'planned' });
    assert.deepEqual(new Desk(storage).state, before);
  }
  storage.setItem = setItem;
  assert.equal(desk.duplicate(), 1);
  assert.equal(desk.state.tasks.length, 2);
});

test('a second desk preserves other saved records and cannot revive a deleted edit', () => {
  const { desk, storage } = workspace();
  const second = new Desk(storage);
  const firstTask = desk.save(draft);
  const secondTask = second.save(draft);
  desk.remove(firstTask.id);
  assert.deepEqual(desk.state.tasks, [secondTask]);
  assert.throws(() => second.save(draft, firstTask.id), /already been deleted/);
  assert.deepEqual(new Desk(storage).state.tasks, [secondTask]);
});

test('unreadable stored data is preserved for recovery', () => {
  const { desk, storage } = workspace();
  storage.setItem(STORAGE_KEY, '{');
  assert.throws(() => desk.save(draft), /could not be read/);
  assert.equal(storage.getItem(STORAGE_KEY), '{');
});
