import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { STORAGE_KEY, loadLedger, updateLedger, saveTask } from '../planner.js';

// Exercise the handlers bound by app.js. These stand-ins record values and
// focus requests. Keyboard traversal and visible focus need a browser.
async function editorFixture(t, drafts) {
  let focusTarget;
  class Element {
    dataset = {};
    events = {};
    parts = new Map();
    attributes = new Map();
    children = [];
    style = {};
    value = '';
    classList = { toggle() {} };
    querySelector(selector) {
      if (!this.parts.has(selector)) this.parts.set(selector, new Element());
      return this.parts.get(selector);
    }
    addEventListener(name, fn) { this.events[name] = fn; }
    replaceChildren(...children) { this.children = children; }
    focus() { focusTarget = this; }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    append(child) { this.children.push(child); }
  }
  const page = new Element();
  const get = id => page.querySelector('#' + id);
  for (const id of ['person-template', 'task-template']) {
    get(id).content = { firstElementChild: { cloneNode: () => new Element() } };
  }
  get('filter-assignee').value = 'all';
  get('filter-status').value = 'all';
  const storage = new Map();
  const window = new Element();
  window.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  };
  const document = { getElementById: get, querySelector: selector => page.querySelector(selector) };
  const list = get('task-list');
  function editButton(id) {
    const card = list.children.find(row => row.dataset.taskId === id);
    const button = card.querySelector('[data-testid="edit-task"]');
    button.dataset.testid = 'edit-task';
    button.closest = selector => ({ button, '[data-task-id]': card })[selector];
    return button;
  }
  async function edit(id) {
    const button = editButton(id);
    button.focus();
    await list.events.click({ target: button });
  }
  function type(field, value) {
    get(field).value = value;
    get('task-form').events.input({ target: get(field) });
  }
  const tasks = updateLedger(window.localStorage, empty => drafts.reduce((current, draft) => saveTask(current, draft), empty));
  globalThis.document = document;
  globalThis.window = window;
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });
  await import('../app.js?scenario=' + encodeURIComponent(t.name));
  return { document, window, get, tasks, edit, editButton, type, focused: () => focusTarget };
}

test('reopening the same saved task preserves its edit draft and Cancel restores the saved values', async t => {
  const original = { title: 'Other scope', assignee: 'Alex', week: '2026-W50', estimate: 6, status: 'planned' };
  const { window, get, tasks: [task], edit, editButton, type, focused } = await editorFixture(t, [original]);
  const storage = window.localStorage;
  type('title', 'Pending new task');
  await edit(task.id);
  const revision = { title: 'Uncommitted revision', assignee: 'Mei', week: '2026-W51', estimate: '2.5', status: 'active' };
  for (const [key, value] of Object.entries(revision)) type(key, value);
  const draft = () => Object.fromEntries(Object.keys(revision).map(key => [key, String(get(key).value)]));

  await edit(task.id);
  assert.deepEqual(draft(), revision);
  assert.equal(focused(), get('title'));
  assert.equal(get('cancel-edit').hidden, false);

  // A storage event reconstructs task objects even if this task is unchanged.
  updateLedger(storage, tasks => saveTask(tasks, { ...original, title: 'Second task' }));
  window.events.storage({ key: STORAGE_KEY });
  await edit(task.id);
  assert.deepEqual(draft(), revision);
  get('cancel-edit').events.click();
  assert.deepEqual(loadLedger(storage)[0], task);
  assert.equal(get('title').value, 'Pending new task');
  assert.equal(focused(), editButton(task.id));
  assert.equal(get('cancel-edit').hidden, true);

  await edit(task.id);
  assert.deepEqual(draft(), { ...original, estimate: String(original.estimate) });

  // Reopening an externally changed record still loads the latest version.
  type('title', 'Local draft');
  updateLedger(storage, tasks => saveTask(tasks, { ...original, estimate: 7 }, task));
  window.events.storage({ key: STORAGE_KEY });
  await edit(task.id);
  assert.equal(get('title').value, original.title);
  assert.equal(Number(get('estimate').value), 7);
});

test('invalid and successful edits, combined filters and full-week export use the same saved ledger', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const layout = { title: 'Layout review', assignee: 'Alex', week: '2026-W50', estimate: 24, status: 'planned' };
  const { document, window, get, tasks, edit, editButton, type, focused } = await editorFixture(t, [
    layout, { ...layout, title: 'Proof', estimate: 0.5, status: 'active' },
    { ...layout, title: 'Layout notes', assignee: 'Mei', estimate: 8, status: 'done' },
    { ...layout, title: 'Type studies', assignee: 'Sam', estimate: 6 },
    { ...layout, title: 'Handoff', week: '2026-W51', estimate: 4 }
  ]);
  const [review, proof, notes, study] = tasks;
  const loads = () => [...document.querySelector('.capacity-band').children, get('team-capacity')].map(node => node.dataset.load);
  const submit = () => get('task-form').events.submit({ preventDefault() {} });
  await edit(proof.id);
  type('estimate', '0');
  await submit();
  assert.equal(get('form-error').hidden, false);
  assert.match(get('form-error').textContent, /greater than 0 and up to 80/);
  assert.equal(focused(), get('estimate'));
  assert.deepEqual(loadLedger(window.localStorage), tasks);
  assert.deepEqual(loads(), ['24.5', '0', '6', '30.5']);

  type('estimate', '0.5');
  type('status', 'done');
  await submit();
  assert.equal(get('form-error').hidden, true);
  assert.equal(focused(), editButton(proof.id));
  assert.deepEqual(loadLedger(window.localStorage)[1], { ...proof, status: 'done' });
  assert.deepEqual(loads(), ['24', '0', '6', '30']);

  get('search').value = 'LAYOUT';
  get('search').events.input();
  get('filter-assignee').value = 'Alex';
  get('filter-assignee').events.change();
  get('filter-status').value = 'planned';
  get('filter-status').events.change();
  const visibleIds = () => get('task-list').children.map(row => row.dataset.taskId);
  assert.deepEqual(visibleIds(), [review.id]);
  assert.equal(get('result-count').textContent, 'Showing 1 of 4 tasks');
  assert.deepEqual(loads(), ['24', '0', '6', '30']);

  let download;
  document.body = { append() {} };
  document.createElement = tag => {
    assert.equal(tag, 'a');
    return {
      click() { download = { name: this.download, blob: resolveObjectURL(this.href) }; },
      remove() {}
    };
  };
  get('export').events.click();
  assert.equal(download.name, 'weekcraft-2026-W50.csv');
  assert.equal(await download.blob.text(), [
    'id,title,assignee,week,estimate,status',
    review.id + ',Layout review,Alex,2026-W50,24,planned',
    proof.id + ',Proof,Alex,2026-W50,0.5,done',
    notes.id + ',Layout notes,Mei,2026-W50,8,done',
    study.id + ',Type studies,Sam,2026-W50,6,planned'
  ].join('\r\n'));
  assert.deepEqual(visibleIds(), [review.id]);
  t.mock.timers.tick(30_000);
});
