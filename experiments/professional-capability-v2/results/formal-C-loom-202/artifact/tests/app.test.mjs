import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DEFAULT_WEEK, STORAGE_KEY, readTasks, saveTask } from '../planner.js';

const nextWeek = '2026-W51';
const blank = { title: '', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '', status: 'planned' };
const agenda = { ...blank, title: 'Workshop agenda', assignee: 'Mei', estimate: '2.5', status: 'active' };
const existing = { ...blank, title: 'Design review', estimate: '4' };

// Only the DOM operations used by the application handlers. Layout, native input
// behavior and the download manager require the parent browser capture.
class Element {
  value = '';
  dataset = {};
  style = {};
  children = [];
  parts = new Map();
  listeners = new Map();
  classList = { add() {}, toggle() {} };

  addEventListener(type, listener) { this.listeners.set(type, listener); }
  dispatch(type, target = this) { this.listeners.get(type)({ target, preventDefault() {} }); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  get lastElementChild() { return this.children.at(-1); }
  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Element());
    return this.parts.get(selector);
  }
  setAttribute() {}
  focus() {}
}

async function openPlanner(t, initialTasks = [existing]) {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const saved = initialTasks.map(task => saveTask(storage, task).task);
  const ids = new Map();
  function byId(id) {
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  }
  const form = byId('task-form');
  const fields = Object.fromEntries(Object.keys(blank).map(name => [name, new Element()]));
  form.elements = { ...fields, namedItem: name => fields[name] };
  form.querySelectorAll = () => [];
  function fill(values) {
    for (const [name, value] of Object.entries(values)) fields[name].value = value;
  }
  const values = () => Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, String(field.value)]));
  form.reset = () => fill(blank);
  form.reset();
  byId('filter-assignee').value = byId('filter-status').value = 'all';
  byId('jump-form').append(new Element());
  for (const name of ['task', 'team', 'person']) {
    byId(name + '-template').content = { firstElementChild: { cloneNode: () => new Element() } };
  }
  const rows = () => byId('list-content').children[1]?.children ?? [];
  const downloads = [];
  globalThis.document = {
    getElementById: byId,
    querySelectorAll: () => rows(),
    body: new Element(),
    createElementNS: () => new Element(),
    createElement(tag) {
      const el = new Element();
      if (tag === 'a') {
        el.click = () => {
          downloads.push({ name: el.download, blob: resolveObjectURL(el.href) });
          t.after(() => URL.revokeObjectURL(el.href));
        };
        el.remove = () => {};
      }
      return el;
    }
  };
  globalThis.window = Object.assign(new Element(), { localStorage: storage });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  t.mock.method(globalThis, 'FormData', function () { return Object.entries(values()); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await import('../app.js?case=' + encodeURIComponent(t.name));
  function edit(id) {
    const row = rows().find(row => row.dataset.taskId === id);
    assert.ok(row, 'Task must be visible to edit it');
    const button = row.querySelector('.edit');
    button.closest = selector => selector === 'button' ? button : row;
    button.classList.contains = name => name === 'edit';
    byId('list-content').dispatch('click', button);
  }
  function view(week) {
    byId('view-week').value = week;
    byId('view-week').dispatch('change');
  }
  return {
    byId, rows, downloads, saved, fill, values, edit, view,
    tasks: () => readTasks(storage),
    submit: () => form.dispatch('submit'),
    cancel: () => byId('cancel').dispatch('click')
  };
}

test('activating the same pencil twice returns focus to the title and preserves unsaved edits', async t => {
  const app = await openPlanner(t);
  const [original] = app.saved;
  app.edit(original.id);
  const draft = { ...existing, title: 'Meeting with product', estimate: '6' };
  app.fill(draft);
  const focusTitle = t.mock.method(app.byId('task-form').elements.title, 'focus');
  for (let activation = 1; activation <= 2; activation++) {
    app.edit(original.id);
    assert.deepEqual(app.values(), draft);
    assert.equal(focusTitle.mock.callCount(), activation);
    assert.deepEqual(app.tasks(), [original]);
  }
  app.submit();
  assert.deepEqual(app.tasks(), [{ ...original, title: draft.title, estimate: 6 }]);
});

test('a storage read failure offers a retry action outside the mobile shortcut hide rule', async t => {
  const app = await openPlanner(t);
  t.mock.method(window.localStorage, 'getItem', () => { throw new Error('Read failed'); }, { times: 1 });
  window.listeners.get('storage')({ key: STORAGE_KEY });
  const retry = app.byId('list-content').children[0].lastElementChild;
  assert.equal(retry.textContent, 'Try again');
  assert.equal(app.byId('jump-form').hidden, true);
  assert.ok(!retry.className.split(' ').includes('empty-form-shortcut'));
  retry.dispatch('click');
  assert.deepEqual(app.rows().map(row => row.dataset.taskId), [app.saved[0].id]);

  app.view(nextWeek);
  const shortcut = app.byId('list-content').children[0].lastElementChild;
  assert.equal(shortcut.textContent, 'Add first task');
  assert.ok(shortcut.className.split(' ').includes('empty-form-shortcut'));
  const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.empty-form-shortcut\s*\{[^}]*display:\s*none\b/);
  assert.doesNotMatch(css, /\.empty\s+\.text-action\s*\{[^}]*display:\s*none\b/);
});

test('saving a move preserves all five fields of the unfinished Add task', async t => {
  const app = await openPlanner(t);
  const [original] = app.saved;
  app.fill(agenda);
  app.edit(original.id);
  assert.deepEqual(app.values(), existing);
  app.fill({ week: nextWeek });
  app.submit();
  assert.deepEqual(app.tasks(), [{ ...original, week: nextWeek }]);
  assert.equal(app.byId('cancel').hidden, true);
  assert.deepEqual(app.values(), agenda);
  app.submit();
  const [moved, added] = app.tasks();
  assert.notEqual(added.id, moved.id);
  assert.deepEqual(added, { ...agenda, id: added.id, estimate: 2.5 });
  assert.deepEqual(app.values(), blank);
});

test('cancelling after a view change restores the original draft week and discards the edit', async t => {
  const app = await openPlanner(t);
  app.fill(agenda);
  app.edit(app.saved[0].id);
  app.fill({ title: 'Do not commit', estimate: '9' });
  app.view(nextWeek);
  app.cancel();
  assert.deepEqual(app.tasks(), app.saved);
  assert.equal(app.byId('view-week').value, nextWeek);
  assert.equal(app.byId('cancel').hidden, true);
  assert.deepEqual(app.values(), agenda);
});

test('a pristine Add task defaults to the viewed week before and after an edit', async t => {
  const app = await openPlanner(t);
  app.view(nextWeek);
  assert.deepEqual(app.values(), { ...blank, week: nextWeek });
  app.view(DEFAULT_WEEK);
  app.edit(app.saved[0].id);
  app.view(nextWeek);
  app.cancel();
  assert.deepEqual(app.values(), { ...blank, week: nextWeek });
});

test('an unfinished Add task can consist of a single changed field', async t => {
  const app = await openPlanner(t);
  for (const change of [{ title: ' ' }, { estimate: '0' }, { assignee: 'Sam' }, { status: 'done' }, { week: '2027-W01' }]) {
    const draft = { ...blank, ...change };
    app.fill(draft);
    app.edit(app.saved[0].id);
    app.view(nextWeek);
    app.cancel();
    assert.deepEqual(app.values(), draft);
    app.view(DEFAULT_WEEK);
  }
});

test('combined filters narrow the list while the export button includes every task in the selected week', async t => {
  const app = await openPlanner(t, [
    agenda,
    { ...agenda, title: 'Agenda, "scope"\nand budget', status: 'done' },
    { ...agenda, assignee: 'Sam' },
    { ...agenda, title: 'Budget review' },
    { ...agenda, week: nextWeek }
  ]);
  const loads = () => app.byId('capacities').children.map(cell => cell.dataset.load);
  const unfilteredLoads = loads();
  assert.deepEqual(unfilteredLoads, ['7.5', '0', '5', '2.5']);
  for (const [id, value, event] of [
    ['search', 'aGeNdA', 'input'], ['filter-assignee', 'Mei', 'change'], ['filter-status', 'active', 'change']
  ]) {
    app.byId(id).value = value;
    app.byId(id).dispatch(event);
  }
  const [a, b, c, d] = app.saved;
  assert.deepEqual(app.rows().map(row => row.dataset.taskId), [a.id]);
  assert.deepEqual(loads(), unfilteredLoads);
  app.byId('export').dispatch('click');
  assert.equal(app.downloads.length, 1);
  const [download] = app.downloads;
  assert.equal(download.name, 'weekcraft-2026-W50.csv');
  assert.equal(await download.blob.text(), [
    'id,title,assignee,week,estimate,status',
    a.id + ',Workshop agenda,Mei,2026-W50,2.5,active',
    b.id + ',"Agenda, ""scope""\nand budget",Mei,2026-W50,2.5,done',
    c.id + ',Workshop agenda,Sam,2026-W50,2.5,active',
    d.id + ',Budget review,Mei,2026-W50,2.5,active'
  ].join('\r\n'));
  app.byId('clear').dispatch('click');
  assert.deepEqual(app.rows().map(row => row.dataset.taskId), [a.id, b.id, c.id, d.id]);
});
