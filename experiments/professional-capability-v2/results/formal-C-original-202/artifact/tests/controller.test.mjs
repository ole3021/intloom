import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import test from 'node:test';
import { DEFAULT_WEEK, readTasks, saveTask } from '../planner.js';

// Exercise the app's event listeners with in-memory controls. Layout, focus
// ring appearance and the actual browser download require a parent capture.
class Control extends EventTarget {
  dataset = {};
  style = {};
  children = [];
  #value = '';
  get value() { return this.#value; }
  set value(value) { this.#value = String(value); }
  parts = new Map();

  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Control());
    return this.parts.get(selector);
  }
  setAttribute(name, value) { this[name] = String(value); }
  replaceChildren(...children) { this.children = children; }
  click() { this.dispatchEvent(new Event('click')); }
  focus() { document.activeElement = this; }
}

function installControls(t, storage) {
  const page = new Control();
  const byId = id => page.querySelector('#' + id);
  const defaults = { title: '', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '', status: 'planned' };
  const form = byId('task-form');
  form.elements = Object.fromEntries(Object.keys(defaults).map(name => [name, new Control()]));
  form.elements.namedItem = name => form.elements[name];
  form.querySelectorAll = () => [];
  function fill(values) {
    for (const [name, value] of Object.entries(values)) form.elements[name].value = String(value);
  }
  form.reset = () => fill(defaults);
  form.reset();
  function formValues() {
    return Object.fromEntries(Object.keys(defaults).map(name => [name, form.elements[name].value]));
  }
  for (const id of ['person-template', 'task-template']) {
    byId(id).content = { firstElementChild: { cloneNode: () => new Control() } };
  }
  byId('team-numbers').parentElement = new Control();
  byId('work-area').firstElementChild = byId('ledger');
  byId('filter-assignee').value = 'all';
  byId('filter-status').value = 'all';

  const link = new Control();
  link.remove = () => {};
  const globals = {
    document: { getElementById: byId, createElement: () => link, body: { append() {} } },
    window: new EventTarget(),
    navigator: {},
    localStorage: storage,
    matchMedia: () => new EventTarget(),
    FormData: class extends Map {
      constructor(source) {
        assert.equal(source, form);
        super(Object.entries(formValues()));
      }
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return { byId, fill, formValues, form, link };
}

test('edit, cancel, reassign and filtered export through the app controller', async t => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const example = { title: 'Design review', assignee: 'Alex', week: DEFAULT_WEEK, estimate: 24, status: 'planned' };
  const main = saveTask(storage, example).task;
  const small = saveTask(storage, { ...example, title: 'Review notes', estimate: 1e-15, status: 'active' }).task;
  const done = saveTask(storage, { ...example, title: 'Review backlog', status: 'done' }).task;
  saveTask(storage, { ...example, week: '2026-W51' });
  const originals = readTasks(storage);
  const { byId, fill, formValues, form, link } = installControls(t, storage);
  await import('../app.js');

  const person = name => byId('people').children.find(person => person.dataset.person === name);
  const team = byId('team-numbers');
  const availability = name => person(name).querySelector('.availability span').textContent;
  assert.equal(person('Alex').dataset.load, '24.000000000000001');
  assert.equal(String(person('Alex').dataset.overloaded), 'true');
  assert.equal(person('Alex').querySelector('.hours strong').textContent, person('Alex').dataset.load);
  assert.equal(availability('Alex'), '0.000000000000001 h over capacity');
  assert.equal(team.parentElement.dataset.load, '24.000000000000001');
  assert.equal(team.textContent, '24.000000000000001 / 60 h');

  const rows = () => byId('task-list').children;
  const edit = id => rows().find(row => row.dataset.taskId === id).querySelector('[data-testid="edit-task"]');
  const pending = { title: '  Unsubmitted draft  ', estimate: '4.5', week: '2026-W51', assignee: 'Sam', status: 'active' };
  fill(pending);
  edit(main.id).click();
  assert.equal(form.elements.title.value, main.title);
  assert.equal(document.activeElement, form.elements.title);
  fill({ title: 'Abandoned change', estimate: '3' });
  byId('cancel-edit').click();
  assert.deepEqual(formValues(), pending);
  assert.deepEqual(readTasks(storage), originals);
  assert.equal(document.activeElement, edit(main.id));

  edit(main.id).click();
  edit(small.id).click();
  fill({ assignee: 'Mei' });
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await Promise.resolve(); // Resume the submit listener after its storage write.
  assert.deepEqual(formValues(), pending);
  assert.deepEqual(readTasks(storage)[1], { ...small, assignee: 'Mei' });
  assert.equal(availability('Alex'), 'Fully booked');
  assert.equal(String(person('Alex').dataset.overloaded), 'false');
  const capacitySnapshot = () => [
    ...byId('people').children.map(person => person.dataset.load), team.parentElement.dataset.load
  ];
  assert.deepEqual(capacitySnapshot(), ['24', '0.000000000000001', '0', '24.000000000000001']);

  edit(small.id).click();
  fill({ estimate: '6.5' });
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await Promise.resolve();
  const revised = { ...small, assignee: 'Mei', estimate: 6.5 };
  assert.deepEqual(readTasks(storage)[1], revised);
  const fullWeek = capacitySnapshot();
  assert.deepEqual(fullWeek, ['24', '6.5', '0', '30.5']);

  await t.test('activating Edit again on the same task preserves every unsaved field', () => {
    edit(small.id).click();
    const revision = { title: 'Draft revision', estimate: '7.25', week: '2026-W51', assignee: 'Sam', status: 'done' };
    fill(revision);
    edit(small.id).click();
    assert.deepEqual(formValues(), revision);
    assert.equal(document.activeElement, form.elements.title);
    assert.deepEqual(readTasks(storage)[1], revised);

    byId('cancel-edit').click();
    assert.deepEqual(formValues(), pending);
    assert.deepEqual(readTasks(storage)[1], revised);
    assert.equal(document.activeElement, edit(small.id));
  });

  for (const [id, value, event] of [
    ['search', 'rEVieW', 'input'], ['filter-assignee', 'Mei', 'change'], ['filter-status', 'active', 'change']
  ]) {
    byId(id).value = value;
    byId(id).dispatchEvent(new Event(event));
  }
  assert.deepEqual(rows().map(row => row.dataset.taskId), [small.id]);
  assert.equal(rows()[0].querySelector('[data-testid="task-title"]').textContent, revised.title);
  assert.equal(rows()[0].querySelector('[data-testid="task-estimate"]').textContent, '6.5 h');
  assert.deepEqual(capacitySnapshot(), fullWeek);

  let exported;
  link.addEventListener('click', () => { exported = resolveObjectURL(link.href); });
  byId('export-csv').click();
  assert.equal(link.download, 'weekcraft-2026-W50.csv');
  const csv = await exported.text();
  assert.equal(csv, [
    'id,title,assignee,week,estimate,status',
    main.id + ',Design review,Alex,2026-W50,24,planned',
    small.id + ',Review notes,Mei,2026-W50,6.5,active',
    done.id + ',Review backlog,Alex,2026-W50,24,done'
  ].join('\r\n'));
  t.diagnostic(link.download + ' (Node controller Blob)\n' + csv);
  t.mock.timers.tick(6500);
});
