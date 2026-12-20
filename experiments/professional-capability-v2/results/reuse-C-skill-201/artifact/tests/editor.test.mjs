import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import test from 'node:test';
import { newPlan, readPlan, saveAssignment, selectWeek, writePlan } from '../planner.js';

// Exercise the app's event handlers in Node. Native control behavior and
// rendering require the parent browser capture.
class TestElement {
  value = '';
  dataset = {};
  style = {};
  classList = { add() {}, remove() {} };
  handlers = new Map();
  parts = new Map();
  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new TestElement());
    return this.parts.get(selector);
  }
  querySelectorAll() { return []; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  cloneNode() { return new TestElement(); }
  focus() {}
  addEventListener(event, handler) { this.handlers.set(event, handler); }
  fire(event, target = this) { return this.handlers.get(event)({ target, preventDefault() {} }); }
}

async function openPlanner(t, plan) {
  const page = new TestElement();
  const field = id => page.querySelector('#' + id);
  const form = field('task-form');
  form.elements = { namedItem: field };
  const defaults = { title: '', estimate: '', assignee: 'Alex', status: 'planned', week: '2026-W50' };
  form.reset = () => {
    for (const [name, value] of Object.entries(defaults)) field(name).value = value;
  };
  field('filter-assignee').value = field('filter-status').value = 'all';
  for (const name of ['capacity-template', 'assignment-template']) {
    field(name).content = { firstElementChild: new TestElement() };
  }
  const saved = new Map();
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  writePlan(storage, plan);

  const globals = {
    document: { getElementById: field, querySelectorAll: () => [] },
    window: new TestElement(),
    navigator: {},
    localStorage: storage,
    FormData: class {
      constructor(activeForm) { assert.equal(activeForm, form); }
      *[Symbol.iterator]() {
        for (const name of Object.keys(defaults)) yield [name, field(name).value];
      }
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await import('../app.js?test=' + encodeURIComponent(t.name));
  function editRow(id) {
    const list = field('task-list');
    const row = list.children.find(item => item.dataset.taskId === id);
    const button = row.querySelector('[data-testid="edit-task"]');
    button.dataset.testid = 'edit-task';
    button.closest = selector => selector === 'button' ? button : row;
    return list.fire('click', button);
  }
  return { field, form, storage, editRow };
}

test('cancel after editing saved assignments restores every field of the unfinished new assignment', async t => {
  const saved = { title: 'Check citations', assignee: 'Alex', week: '2026-W50', estimate: 2, status: 'planned' };
  let book = saveAssignment(newPlan(), saved);
  book = saveAssignment(book, { ...saved, title: 'Review interview' });
  const { field, form, storage, editRow } = await openPlanner(t, book);
  const draft = {
    title: ' Follow-up interview\nwith editor ', estimate: '3', assignee: 'Mei', week: '2027-W01', status: 'active',
  };
  for (const [name, value] of Object.entries(draft)) field(name).value = value;
  await field('week').fire('input');
  for (const task of book.tasks) {
    await editRow(task.id);
    assert.equal(field('title').value, task.title);
    field('title').value = 'Unsubmitted revision';
  }
  await field('cancel').fire('click');
  assert.equal(field('editor-heading').textContent, 'New assignment');
  assert.equal(field('cancel').hidden, true);
  for (const [name, value] of Object.entries(draft)) assert.equal(field(name).value, value, name);
  assert.deepEqual(readPlan(storage), book);
  await form.fire('submit');
  const tasks = readPlan(storage).tasks;
  assert.deepEqual(tasks.slice(0, -1), book.tasks);
  assert.deepEqual(tasks.at(-1), { ...draft, title: draft.title.trim(), estimate: 3, id: tasks.at(-1).id });
  assert.equal(field('title').value, '');
});

test('saving an edit restores the new draft and updates its suggested week after navigation', async t => {
  const task = { title: 'Read field notes', estimate: 3, assignee: 'Sam', week: '2026-W50', status: 'active' };
  const book = saveAssignment(newPlan(), task);
  const { field, form, storage, editRow } = await openPlanner(t, book);
  field('title').value = 'Call the editor';
  await editRow(book.tasks[0].id);
  field('view-week').value = '2026-W51';
  await field('view-week').fire('change');
  field('title').value = 'Annotate field notes';
  await form.fire('submit');
  assert.deepEqual(readPlan(storage).tasks, [{ ...book.tasks[0], title: 'Annotate field notes' }]);
  assert.equal(field('title').value, 'Call the editor');
  assert.equal(field('week').value, '2026-W51');
  assert.equal(field('estimate').value, '');
});

test('capacity cards expose and display the same full decimal loads and excess', async t => {
  let plan = newPlan();
  for (const [assignee, estimate] of [['Alex', 24], ['Alex', 1e-15], ['Mei', 20], ['Sam', 16]]) {
    plan = saveAssignment(plan, { title: 'Interview', assignee, estimate, week: plan.selectedWeek, status: 'active' });
  }
  const { field } = await openPlanner(t, plan);
  const cards = field('capacities').children;
  for (const [hook, load] of [['capacity-Alex', '24.000000000000001'], ['team-capacity', '60.000000000000001']]) {
    const card = cards.find(item => item.dataset.testid === hook);
    assert.equal(card.dataset.load, load);
    assert.equal(String(card.dataset.overloaded), 'true');
    assert.equal(card.querySelector('.load').textContent, load);
    assert.equal(card.querySelector('.remaining').textContent, '0.000000000000001 h over capacity');
  }
});

test('week navigation and duplication preserve a chosen draft destination until save', async t => {
  const source = '2026-W53';
  const task = { title: 'Estuary source check', estimate: 4, assignee: 'Mei', week: source, status: 'active' };
  const { field, form, storage } = await openPlanner(t, saveAssignment(selectWeek(newPlan(), source), task));
  async function browse(week) {
    field('view-week').value = week;
    await field('view-week').fire('change');
  }
  assert.equal(field('week').value, source);
  field('title').value = 'Next issue interview';
  field('estimate').value = '3';
  field('week').value = '2027-W05';
  await field('week').fire('input');

  // Visit the chosen destination and leave it again before duplicating.
  await browse('2027-W05');
  await browse(source);
  assert.equal(field('week').value, '2027-W05');
  field('search-input').value = 'missing';
  field('filter-assignee').value = 'Sam';
  field('filter-status').value = 'done';
  await field('search-input').fire('input');
  assert.equal(field('task-list').children.length, 0);
  await field('duplicate').fire('click');
  assert.equal(field('view-week').value, '2027-W01');
  assert.equal(field('search-input').value, '');
  assert.equal(field('filter-assignee').value, 'all');
  assert.equal(field('filter-status').value, 'all');
  assert.equal(field('task-list').children.length, 1);
  assert.equal(field('week').value, '2027-W05');
  await form.fire('submit');
  const book = readPlan(storage);
  assert.equal(book.selectedWeek, '2027-W01');
  assert.deepEqual(book.tasks.map(task => [task.title, task.week, task.estimate, task.status]), [
    ['Estuary source check', source, 4, 'active'],
    ['Estuary source check', '2027-W01', 4, 'planned'],
    ['Next issue interview', '2027-W05', 3, 'planned'],
  ]);
  assert.equal(field('week').value, '2027-W01');
  await browse('2027-W12');
  assert.equal(field('week').value, '2027-W12');
  await field('duplicate').fire('click');
  assert.equal(field('week').value, '2027-W13');
});

test('a filtered rollover week exports its full CSV and appends all assignments to the next ledger', async t => {
  const source = '2026-W53';
  const target = '2027-W01';
  let book = selectWeek(newPlan(), source);
  for (const assignment of [
    { week: source, title: 'Estuary, "interview"\nDay two', assignee: 'Alex', estimate: 25, status: 'active' },
    { week: source, title: 'Source check', assignee: 'Mei', estimate: 2.5, status: 'planned' },
    { week: source, title: 'Draft review', assignee: 'Sam', estimate: 4, status: 'done' },
    { week: target, title: 'Archive visit', assignee: 'Sam', estimate: 3, status: 'active' },
  ]) book = saveAssignment(book, assignment);
  const { field, storage } = await openPlanner(t, book);
  const loads = () => field('capacities').children.map(card => card.dataset.load);
  const sourceLoads = ['27.5', '25', '2.5', '0'];
  assert.deepEqual(loads(), sourceLoads);
  field('search-input').value = 'sOuRcE';
  await field('search-input').fire('input');
  field('filter-assignee').value = 'Mei';
  await field('filter-assignee').fire('change');
  field('filter-status').value = 'planned';
  await field('filter-status').fire('change');
  assert.deepEqual(field('task-list').children.map(row => row.dataset.taskId), [book.tasks[1].id]);
  assert.deepEqual(loads(), sourceLoads);

  const link = { click: t.mock.fn(), remove() {} };
  document.body = { append() {} };
  document.createElement = tag => { assert.equal(tag, 'a'); return link; };
  await field('export').fire('click');
  assert.equal(link.click.mock.callCount(), 1);
  assert.equal(link.download, 'field-notes-2026-W53.csv');
  const contents = await resolveObjectURL(link.href).text();
  URL.revokeObjectURL(link.href);
  assert.equal(contents, [
    'id,title,assignee,week,estimate,status',
    book.tasks[0].id + ',"Estuary, ""interview""\nDay two",Alex,2026-W53,25,active',
    book.tasks[1].id + ',Source check,Mei,2026-W53,2.5,planned',
    book.tasks[2].id + ',Draft review,Sam,2026-W53,4,done',
  ].join('\r\n') + '\r\n');

  await field('duplicate').fire('click');
  assert.equal(field('view-week').value, target);
  assert.equal(field('search-input').value, '');
  assert.equal(field('filter-assignee').value, 'all');
  assert.equal(field('filter-status').value, 'all');
  const updated = readPlan(storage);
  assert.equal(updated.selectedWeek, target);
  assert.deepEqual(updated.tasks.slice(0, 4), book.tasks);
  const copies = updated.tasks.slice(4);
  assert.equal(copies.length, 3);
  for (const [i, copy] of copies.entries()) {
    assert.deepEqual(copy, { ...book.tasks[i], id: copy.id, week: target, status: 'planned' });
  }
  assert.equal(new Set(updated.tasks.map(task => task.id)).size, 7);
  assert.deepEqual(field('task-list').children.map(row => row.dataset.taskId),
    [book.tasks[3], ...copies].map(task => task.id));
  assert.deepEqual(loads(), ['34.5', '25', '2.5', '7']);
});
