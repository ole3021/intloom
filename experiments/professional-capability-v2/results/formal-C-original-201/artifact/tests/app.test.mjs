import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveObjectURL } from 'node:buffer';
import { DEFAULT_WEEK, taskStore } from '../planner.js';

// Exercise the app's registered handlers in Node. The fixture provides control
// values, template children, events and focus; it does not simulate layout.
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

class Element {
  value = '';
  children = [];
  dataset = {};
  style = {};
  attributes = new Map();
  selectors = new Map();
  listeners = new Map();
  get childElementCount() { return this.children.length; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children.flatMap(child => child.isFragment ? child.children : [child]); }
  querySelector(selector) {
    if (!this.selectors.has(selector)) this.selectors.set(selector, new Element());
    return this.selectors.get(selector);
  }
  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
  focus() { document.activeElement = this; }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  async dispatch(type) {
    for (const listener of this.listeners.get(type) ?? []) {
      await listener({ type, preventDefault() {} });
    }
  }
}

async function openWorkspace(t, tasks) {
  const values = new Map();
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value))
  };
  const db = taskStore(localStorage);
  for (const task of tasks) db.save(task);
  const byId = new Map(Array.from(html.matchAll(/\sid="([^"]+)"/g), match => [match[1], new Element()]));
  const get = id => byId.get(id);
  const fields = { title: '', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '', status: 'planned' };
  const form = get('task-form');
  form.elements = { namedItem: name => get(name + '-input') };
  form.reset = () => {
    for (const [name, value] of Object.entries(fields)) form.elements.namedItem(name).value = value;
  };
  for (const id of ['task-template', 'person-template']) {
    get(id).content = { firstElementChild: { cloneNode: () => new Element() } };
  }
  get('filter-assignee').value = 'all';
  get('filter-status').value = 'all';
  const band = new Element();
  globalThis.document = {
    getElementById: get, querySelector: selector => selector === '.capacity-band' ? band : null,
    createDocumentFragment: () => Object.assign(new Element(), { isFragment: true }),
    createElement: () => new Element()
  };
  globalThis.window = Object.assign(new Element(), { localStorage });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await import('../app.js?test=' + encodeURIComponent(t.name));
  return { get, form, db, band };
}

const saved = { title: 'Review', assignee: 'Alex', week: DEFAULT_WEEK, estimate: 24, status: 'planned' };
const child = (card, testId) => card.querySelector('[data-testid="' + testId + '"]');

test('reopening the same task focuses its title and preserves draft values and validation', async t => {
  const { get, form, db } = await openWorkspace(t, [{ ...saved, title: 'QA handoff', estimate: 9.5 }]);
  const [original] = db.read();
  const edit = child(get('task-list').children[0], 'edit-task');
  const title = get('title-input');
  const estimate = get('estimate-input');
  const errors = get('validation-error');
  await edit.dispatch('click');
  title.value = 'Revised QA handoff';
  estimate.value = '2.5';
  await form.dispatch('input');
  edit.focus();
  await edit.dispatch('click');
  assert.equal(document.activeElement, title);
  assert.equal(title.value, 'Revised QA handoff');
  assert.equal(estimate.value, '2.5');
  assert.equal(errors.hidden, true);

  estimate.value = '0';
  await form.dispatch('submit');
  assert.equal(errors.hidden, false);
  const message = errors.children[0].textContent;
  await edit.dispatch('click');
  assert.equal(document.activeElement, title);
  assert.equal(title.value, 'Revised QA handoff');
  assert.equal(estimate.value, '0');
  assert.equal(errors.hidden, false);
  assert.equal(errors.children[0].textContent, message);
  assert.equal(estimate.attributes.get('aria-invalid'), 'true');
  assert.deepEqual(db.read(), [original]);

  estimate.value = '2.5';
  await form.dispatch('input');
  assert.equal(errors.hidden, true);
  await form.dispatch('submit');
  assert.deepEqual(db.read(), [{ ...original, title: 'Revised QA handoff', estimate: 2.5 }]);
});

test('Cancel restores the entire Add draft and focuses the invoking Edit button', async t => {
  const { get, form, db } = await openWorkspace(t, [{ ...saved, title: 'Other task' }, saved]);
  const original = db.read();
  const draft = { title: '  Unfinished planning note\n', assignee: 'Mei', week: '2026-W51', estimate: '4.00', status: 'active' };
  const field = name => form.elements.namedItem(name);
  for (const [name, value] of Object.entries(draft)) field(name).value = value;
  await form.dispatch('input');
  const card = get('task-list').children[1];
  const edit = child(card, 'edit-task');
  await edit.dispatch('click');
  assert.equal(field('title').value, saved.title);
  assert.equal(document.activeElement, field('title'));
  field('title').value = 'Discard this change';
  field('estimate').value = '12';
  await form.dispatch('input');
  await get('cancel-edit').dispatch('click');
  for (const [name, value] of Object.entries(draft)) assert.equal(field(name).value, value, name);
  assert.equal(document.activeElement, edit);
  assert.equal(get('cancel-edit').hidden, true);
  assert.equal(get('editor-heading').textContent, 'Add task');
  assert.equal(child(card, 'task-title').textContent, saved.title);
  assert.deepEqual(db.read(), original);

  await form.dispatch('submit');
  const afterSave = db.read();
  assert.deepEqual(afterSave.slice(0, 2), original);
  assert.equal(afterSave.length, 3);
  const { id, ...added } = afterSave[2];
  assert.ok(original.every(task => task.id !== id));
  assert.deepEqual(added, { ...draft, title: draft.title.trim(), estimate: 4 });
  assert.equal(field('title').value, '');
});

test('capacity cells show the exact overload even when the numeric load rounds to capacity', async t => {
  const { get, band } = await openWorkspace(t, [
    saved, { ...saved, estimate: 1e-15 },
    { ...saved, assignee: 'Mei', estimate: 20 }, { ...saved, assignee: 'Sam', estimate: 16 }
  ]);
  const alex = band.children.find(cell => cell.dataset.testid === 'capacity-Alex');
  for (const [cell, total] of [[alex, '24.000000000000001'], [get('team-capacity'), '60.000000000000001']]) {
    assert.equal(cell.dataset.overloaded, 'true');
    assert.equal(cell.dataset.load, total);
    assert.equal(cell.querySelector('.load').textContent, total);
    assert.equal(cell.querySelector('.availability').textContent, '1e-15 h over capacity');
  }
});

test('combined filters narrow the list while the export handler includes every weekly task', async t => {
  const { get, db } = await openWorkspace(t, [
    { ...saved, title: 'QA review', status: 'active', estimate: 2.25 },
    { ...saved, title: 'Planning', status: 'active' },
    { ...saved, title: 'Review, "notes"\nand checklist', assignee: 'Mei', status: 'active', estimate: 6 },
    { ...saved, title: 'Review archive', status: 'done', estimate: 4 },
    { ...saved, title: 'Review next week', week: '2026-W51', status: 'active' }
  ]);
  const [qa, planning, notes, archive] = db.read();
  const visible = () => get('task-list').children.map(card => card.dataset.taskId);
  get('search-input').value = 'rEvIeW';
  await get('search-input').dispatch('input');
  assert.deepEqual(visible(), [qa.id, notes.id, archive.id]);
  get('filter-assignee').value = 'Alex';
  await get('filter-assignee').dispatch('change');
  assert.deepEqual(visible(), [qa.id, archive.id]);
  get('filter-status').value = 'active';
  await get('filter-status').dispatch('change');
  assert.deepEqual(visible(), [qa.id]);
  assert.equal(get('team-capacity').dataset.load, '32.25');

  let download;
  document.body = {
    append(link) {
      link.click = () => { download = { filename: link.download, blob: resolveObjectURL(link.href) }; };
      link.remove = () => {};
    }
  };
  await get('export-csv').dispatch('click');
  t.mock.timers.tick(1000);
  assert.equal(download.filename, 'weekcraft-2026-W50.csv');
  assert.equal(await download.blob.text(), [
    'id,title,assignee,week,estimate,status',
    qa.id + ',QA review,Alex,2026-W50,2.25,active',
    planning.id + ',Planning,Alex,2026-W50,24,active',
    notes.id + ',"Review, ""notes""\nand checklist",Mei,2026-W50,6,active',
    archive.id + ',Review archive,Alex,2026-W50,4,done'
  ].join('\r\n'));

  await get('clear-filters').dispatch('click');
  assert.deepEqual(visible(), [qa.id, planning.id, notes.id, archive.id]);
  assert.equal(get('team-capacity').dataset.load, '32.25');
});

test('switching between saved tasks and saving an edit preserves an incomplete Add draft', async t => {
  const { get, form, db } = await openWorkspace(t, [saved, { ...saved, title: 'Handoff' }]);
  const [review, handoff] = db.read();
  get('title-input').value = 'Follow up next week';
  await form.dispatch('input');
  await form.dispatch('submit');
  assert.equal(get('validation-error').hidden, false);
  const [first, second] = get('task-list').children;
  await child(first, 'edit-task').dispatch('click');
  get('title-input').value = 'Discard review edit';
  await child(second, 'edit-task').dispatch('click');
  assert.equal(get('validation-error').hidden, true);
  get('status-input').value = 'done';
  await form.dispatch('submit');
  assert.deepEqual(db.read(), [review, { ...handoff, status: 'done' }]);
  assert.equal(get('title-input').value, 'Follow up next week');
  assert.equal(get('estimate-input').value, '');
  assert.equal(get('validation-error').hidden, false);
  assert.equal(get('estimate-input').attributes.get('aria-invalid'), 'true');
});
