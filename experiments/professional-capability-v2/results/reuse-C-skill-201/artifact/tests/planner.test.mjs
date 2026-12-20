import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AssignmentError, availableHours, deleteAssignment, duplicateWeek, exportWeek, filterTasks, newPlan,
  offsetWeek, readPlan, roster, saveAssignment, selectWeek, storageKey, weekCapacity, weekStart,
  weekTasks, writePlan,
} from '../planner.js';

const draft = {
  title: 'Verify interview sources', assignee: 'Alex', week: '2026-W50', estimate: '1.5', status: 'planned',
};
const source = '2026-W53';
const target = '2027-W01';
const specialTitle = 'Estuary, "field notes"\nSecond interview';

function fixture() {
  const records = [
    { title: specialTitle, estimate: 25, status: 'active' },
    { title: 'Source check', assignee: 'Mei', estimate: 2.5 },
    { title: 'Draft review', assignee: 'Sam', estimate: 4, status: 'done' },
    { title: 'Draft review', week: target, assignee: 'Sam', estimate: 3, status: 'active' },
    { title: 'Archive visit', week: '2024-W01' },
  ];
  return records.reduce((plan, data) => saveAssignment(plan, { ...draft, week: source, ...data }),
    selectWeek(newPlan(), source));
}

function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('first opening has an empty ledger and the full fixed budget', () => {
  const plan = readPlan(memoryStorage());
  assert.deepEqual(plan, { selectedWeek: '2026-W50', tasks: [] });
  const { people, team } = weekCapacity(weekTasks(plan));
  assert.deepEqual(team, { load: 0, loadText: '0', capacity: 60, overloaded: false, remaining: 60, remainingText: '60' });
  assert.deepEqual(roster, { Alex: 24, Mei: 20, Sam: 16 });
  for (const [name, hours] of Object.entries(roster)) {
    assert.deepEqual(people[name], {
      load: 0, loadText: '0', capacity: hours, overloaded: false, remaining: hours, remainingText: String(hours),
    });
    assert.equal(availableHours(people[name]), hours + ' h available');
  }
});

test('rejected submissions identify the fields that need correction and preserve the book', () => {
  const plan = fixture();
  const before = structuredClone(plan);
  const inputs = {
    title: ['', '  \n\t ', 'a'.repeat(121)],
    estimate: ['', '  ', 'zero', NaN, -1, 0, 80.01, Infinity],
    week: ['2027-W53', '2026-W00', '2026-12-07', ''],
    assignee: ['all', 'Jo', 'constructor'],
    status: ['finished', 'all'],
  };
  for (const [field, invalidValues] of Object.entries(inputs)) {
    for (const value of invalidValues) {
      assert.throws(() => saveAssignment(plan, { ...draft, [field]: value }, plan.tasks[0].id),
        error => error instanceof AssignmentError && Boolean(error.fields[field]));
    }
  }
  assert.throws(() => saveAssignment(plan, { ...draft, title: '', estimate: '' }),
    error => Object.keys(error.fields).join(',') === 'title,estimate');
  assert.deepEqual(plan, before);
});

test('valid titles trim at the boundaries and estimates are stored as numbers', () => {
  const title = 's'.repeat(120);
  let plan = saveAssignment(newPlan(), { ...draft, title: '  ' + title + '\n', estimate: '0.25' });
  assert.equal(plan.tasks[0].title, title);
  assert.equal(plan.tasks[0].estimate, 0.25);
  plan = saveAssignment(plan, { ...draft, title: '  Read\nnotes  ', estimate: '80' });
  assert.equal(plan.tasks[1].title, 'Read\nnotes');
  assert.equal(plan.tasks[1].estimate, 80);
  assert.notEqual(plan.tasks[0].id, plan.tasks[1].id);
});

test('an edit keeps the ID across reassignment, week move and status change', () => {
  const original = fixture();
  const assignment = original.tasks[0];
  const edited = { ...assignment, title: 'Review transcript', assignee: 'Sam', week: target, estimate: 0.25, status: 'done' };
  assert.equal(original.tasks[0].title, specialTitle);
  const updated = saveAssignment(original, edited, assignment.id);
  assert.deepEqual(updated.tasks[0], edited);
  assert.deepEqual(updated.tasks.slice(1), original.tasks.slice(1));
  assert.equal(weekTasks(updated).length, 2);
  assert.equal(weekTasks(selectWeek(updated, target)).length, 2);
  assert.equal(weekCapacity(weekTasks(updated)).people.Alex.load, 0);
  const removed = deleteAssignment(updated, edited.id);
  assert.deepEqual(removed.tasks, original.tasks.slice(1));
  assert.throws(() => saveAssignment(removed, edited, edited.id), /deleted/);
  assert.deepEqual(original.tasks[0], assignment);
});

test('search, owner and status intersect after week selection, independently of capacity', () => {
  const plan = fixture();
  const week = weekTasks(plan);
  const filters = { search: 'OuRcE', assignee: 'Mei', status: 'planned' };
  assert.deepEqual(filterTasks(week, filters), [plan.tasks[1]]);
  assert.deepEqual(filterTasks(week, { ...filters, status: 'done' }), []);
  assert.deepEqual(filterTasks(week, { ...filters, assignee: 'Alex' }), []);
  assert.deepEqual(filterTasks(week), plan.tasks.slice(0, 3));
  const { people, team } = weekCapacity(week);
  assert.deepEqual(people.Alex, { load: 25, loadText: '25', capacity: 24, overloaded: true, remaining: -1, remainingText: '-1' });
  assert.equal(availableHours(people.Alex), '1 h over capacity');
  assert.equal(people.Mei.load, 2.5);
  assert.equal(people.Sam.load, 0);
  assert.equal(team.load, 27.5);
  assert.equal(team.capacity, 60);
});

test('decimal hours add cleanly and a fully booked week is at capacity', () => {
  const tasks = [0.1, 0.2, 1e-5].map(estimate => ({ ...draft, estimate }));
  assert.equal(weekCapacity(tasks).people.Alex.load, 0.30001);
  assert.equal(weekCapacity(tasks).people.Alex.remaining, 23.69999);
  const full = weekCapacity([{ ...draft, estimate: 24 }]).people.Alex;
  assert.equal(full.overloaded, false);
  assert.equal(availableHours(full), 'At capacity');
});

test('a fractional hour beyond a full budget appears in both studio and personal totals', () => {
  let plan = newPlan();
  for (const [assignee, estimate] of [['Alex', 24], ['Alex', 1e-15], ['Mei', 20], ['Sam', 16]]) {
    plan = saveAssignment(plan, { ...draft, assignee, estimate, status: 'active' });
  }
  const { people, team } = weekCapacity(weekTasks(plan));
  assert.equal(people.Alex.loadText, '24.000000000000001');
  assert.equal(team.loadText, '60.000000000000001');
  for (const budget of [people.Alex, team]) {
    assert.equal(budget.overloaded, true);
    assert.equal(budget.remaining, -1e-15);
    assert.equal(availableHours(budget), '0.000000000000001 h over capacity');
  }
  assert.equal(availableHours(people.Mei), 'At capacity');
  assert.equal(availableHours(people.Sam), 'At capacity');
});

test('ISO weeks use the Thursday year and UTC at both lengths of year boundary', () => {
  for (const [week, next, monday] of [
    ['2026-W50', '2026-W51', '2026-12-07'],
    ['2026-W53', '2027-W01', '2026-12-28'],
    ['2027-W01', '2027-W02', '2027-01-04'],
    ['2027-W52', '2028-W01', '2027-12-27'],
    ['2020-W53', '2021-W01', '2020-12-28'],
    ['2015-W01', '2015-W02', '2014-12-29'],
    ['0099-W01', '0099-W02', '0098-12-29'],
  ]) {
    assert.equal(weekStart(week).toISOString().slice(0, 10), monday);
    assert.equal(offsetWeek(week, 1), next);
  }
  for (const invalid of ['2027-W53', '2026-W54', '0000-W01', '2026-W0', '2026-W2']) {
    assert.equal(weekStart(invalid), null);
    assert.throws(() => selectWeek(newPlan(), invalid));
  }
});

test('duplicate appends every source assignment despite filters and persists the new week', () => {
  const original = fixture();
  const before = structuredClone(original);
  const filters = { search: 'check', assignee: 'Mei', status: 'planned' };
  assert.equal(filterTasks(weekTasks(original), filters).length, 1);
  const updated = duplicateWeek(original);
  assert.equal(updated.selectedWeek, target);
  assert.deepEqual(original, before);
  assert.deepEqual(updated.tasks.slice(0, before.tasks.length), before.tasks);
  assert.equal(updated.tasks.length, 8);
  const copies = updated.tasks.slice(before.tasks.length);
  const originals = weekTasks(before);
  for (const [i, task] of copies.entries()) {
    assert.deepEqual(task, { ...originals[i], id: task.id, week: target, status: 'planned' });
    assert.ok(task.id);
  }
  assert.equal(new Set(updated.tasks.map(task => task.id)).size, updated.tasks.length);
  const inTarget = weekTasks(updated);
  assert.equal(inTarget.length, 4);
  assert.equal(inTarget.filter(task => task.title === 'Draft review').length, 2);
  assert.equal(weekCapacity(inTarget).team.load, 34.5);
  const storage = memoryStorage();
  writePlan(storage, updated);
  const reloaded = readPlan(storage);
  assert.deepEqual(reloaded, updated);

  const second = duplicateWeek(reloaded);
  assert.equal(second.selectedWeek, '2027-W02');
  assert.deepEqual(second.tasks.slice(0, 8), updated.tasks);
  assert.equal(second.tasks.length, 12);
  assert.equal(new Set(second.tasks.map(task => task.id)).size, 12);
  const secondCopies = weekTasks(second);
  for (const [i, task] of secondCopies.entries()) {
    assert.deepEqual(task, { ...inTarget[i], week: '2027-W02', id: task.id, status: 'planned' });
  }
});

test('duplicating an empty issue advances to its populated successor with no new IDs', () => {
  const plan = saveAssignment(selectWeek(newPlan(), '2027-W52'), { ...draft, week: '2028-W01' });
  const next = duplicateWeek(plan);
  assert.equal(next.selectedWeek, '2028-W01');
  assert.deepEqual(next.tasks, plan.tasks);
  assert.deepEqual(weekTasks(next), plan.tasks);
});

test('CSV uses the exact schema, CRLF records and lossless quoting across the full week', () => {
  let plan = fixture();
  plan = saveAssignment(plan, { ...draft, week: source, title: 'Read\rnotes\r\nagain' });
  const week = weekTasks(plan);
  assert.equal(filterTasks(week, { search: 'no matches' }).length, 0);
  const csv = exportWeek(plan);
  assert.equal(csv.filename, 'field-notes-2026-W53.csv');
  const header = 'id,title,assignee,week,estimate,status';
  const [a, b, c, d] = week;
  const expected = [
    header, a.id + ',"Estuary, ""field notes""\nSecond interview",Alex,2026-W53,25,active',
    b.id + ',Source check,Mei,2026-W53,2.5,planned', c.id + ',Draft review,Sam,2026-W53,4,done',
    d.id + ',"Read\rnotes\r\nagain",Alex,2026-W53,1.5,planned',
  ].join('\r\n') + '\r\n';
  assert.equal(csv.contents, expected);
  assert.equal(exportWeek(newPlan()).contents, header + '\r\n');
});

test('storage round trips CRUD changes and reports malformed saved documents', () => {
  const storage = memoryStorage();
  const plan = fixture();
  writePlan(storage, plan);
  assert.deepEqual(readPlan(storage), plan);
  const removed = deleteAssignment(plan, plan.tasks[0].id);
  writePlan(storage, removed);
  assert.deepEqual(readPlan(storage), removed);
  for (const bad of ['{', '{}', JSON.stringify({ ...plan, tasks: [plan.tasks[0], plan.tasks[0]] })]) {
    storage.setItem(storageKey, bad);
    assert.throws(() => readPlan(storage));
    assert.equal(storage.getItem(storageKey), bad);
  }
});
