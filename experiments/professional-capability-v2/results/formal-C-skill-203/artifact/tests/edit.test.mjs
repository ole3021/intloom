import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { taskStore } from '../planner.js';

const kickoff = { title: 'Kickoff', assignee: 'Alex', week: '2026-W50', estimate: 3, status: 'active' };
const archive = { ...kickoff, title: 'Review archive', assignee: 'Mei', estimate: 6, status: 'planned' };

// Run the page's registered handlers against isolated controls and storage.
async function openPage(t, tasks) {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const store = taskStore(storage);
  const saved = tasks.map(task => store.save(task).saved);

  const defaults = { title: '', assignee: 'Alex', week: '', estimate: '', status: 'planned' };
  let focused;
  function element() {
    const parts = new Map();
    const classes = new Set();
    const attributes = new Map();
    return {
      dataset: {}, style: {}, children: [], value: '',
      classList: {
        toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
        contains: name => classes.has(name),
      },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      getAttribute(name) { return attributes.get(name) ?? null; },
      removeAttribute(name) { attributes.delete(name); },
      focus() { focused = this; },
      addEventListener(type, listener) { this['on' + type] = listener; },
      querySelector(selector) {
        if (!parts.has(selector)) parts.set(selector, element());
        return parts.get(selector);
      },
      append(child) { this.children.push(child); },
      replaceChildren(...children) { this.children = children; },
    };
  }
  const page = element();
  const byId = id => page.querySelector('#' + id);
  const controls = Object.keys(defaults).map(name => Object.assign(byId(name + '-input'), { name }));
  const form = byId('task-form');
  form.elements = { namedItem: name => byId(name + '-input') };
  form.querySelectorAll = () => controls;
  form.querySelector = selector => {
    assert.equal(selector, '[aria-invalid=true]');
    return controls.find(control => control.getAttribute('aria-invalid') === 'true') ?? null;
  };
  form.reset = () => controls.forEach(control => { control.value = defaults[control.name]; });
  for (const id of ['card-template', 'person-template']) {
    byId(id).content = { firstElementChild: { cloneNode: element } };
  }
  for (const id of ['filter-assignee', 'filter-status']) byId(id).value = 'all';
  const list = byId('task-list');
  list.replaceChildren = fragment => { list.children = fragment.children; };
  globalThis.document = { getElementById: byId, createDocumentFragment: element };
  globalThis.window = {
    localStorage: storage, addEventListener() {},
    confirm: message => assert.fail('Unexpected confirmation: ' + message),
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });
  const NativeFormData = FormData;
  t.mock.method(globalThis, 'FormData', function (submittedForm) {
    assert.equal(submittedForm, form);
    const data = new NativeFormData();
    for (const control of controls) data.set(control.name, control.value);
    return data;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await import('../app.js?test=' + encodeURIComponent(t.name));

  function clickEdit(id) {
    const card = list.children.find(card => card.dataset.taskId === id);
    assert.ok(card, 'the saved task is visible');
    const button = card.querySelector('.edit-button');
    button.dataset.testid = 'edit-task';
    button.closest = selector => ({ button, '.task-card': card })[selector];
    button.focus();
    list.onclick({ target: button });
  }
  return { store, saved, byId, list, clickEdit, focus: () => focused,
    submit: () => form.onsubmit({ preventDefault() {} }) };
}

test('activating Edit again preserves the draft and saves it under the original ID', async t => {
  const { store, saved: [original], byId, list, clickEdit, focus, submit } = await openPage(t, [kickoff]);
  const title = byId('title-input');
  clickEdit(original.id);
  assert.equal(title.value, 'Kickoff');
  title.value = 'Unsaved revision';
  clickEdit(original.id);
  assert.equal(title.value, 'Unsaved revision');
  assert.equal(focus(), title);
  assert.deepEqual(store.read(), [original]);
  submit();
  assert.deepEqual(store.read(), [{ ...original, title: 'Unsaved revision' }]);
  assert.equal(list.children[0].querySelector('.task-title').textContent, 'Unsaved revision');
});

test('switching editors protects dirty fields and only discards them after confirmation', async t => {
  const { store, saved, byId, clickEdit, focus } = await openPage(t, [kickoff, archive]);
  const [first, second] = saved;
  clickEdit(first.id);
  clickEdit(second.id); // Clean switches need no prompt.
  const drafts = {
    title: 'Reschedule review', estimate: '', assignee: 'Sam', status: 'done', week: '2027-W01',
  };
  let discard = false;
  const prompts = t.mock.method(window, 'confirm', () => discard);
  for (const [name, value] of Object.entries(drafts)) {
    const input = byId(name + '-input');
    const initial = input.value;
    input.value = value;
    clickEdit(first.id);
    assert.equal(input.value, value, 'declining retains the unsaved ' + name);
    assert.equal(focus(), byId('title-input'));
    input.value = initial;
  }
  assert.equal(prompts.mock.callCount(), 5);
  byId('title-input').value = drafts.title;
  discard = true;
  clickEdit(first.id);
  assert.equal(prompts.mock.callCount(), 6);
  assert.equal(byId('title-input').value, first.title);
  clickEdit(second.id);
  assert.equal(byId('title-input').value, second.title);
  assert.deepEqual(store.read(), saved);
});

test('empty-week guidance identifies the open draft and how to start a task in the viewed week', async t => {
  const { store, saved: [task], byId, clickEdit, focus } = await openPage(t, [kickoff]);
  clickEdit(task.id);
  const title = byId('title-input');
  title.value = 'Revised kickoff';
  const view = byId('view-week');
  view.value = '2026-W52';
  view.onchange();
  const detail = byId('empty-detail');
  assert.equal(byId('empty').hidden, false);
  assert.match(detail.textContent, /2026-W50/);
  assert.match(detail.textContent, /save.*cancel.*2026-W52/i);
  const draftWeek = byId('week-input');
  draftWeek.value = '2026-W51';
  byId('task-form').oninput({ target: draftWeek });
  assert.match(detail.textContent, /2026-W51/);
  const action = byId('empty-action');
  assert.equal(action.querySelector('span').textContent, 'Continue editing');
  action.onclick();
  assert.equal(focus(), title);
  assert.equal(title.value, 'Revised kickoff');
  assert.equal(draftWeek.value, '2026-W51');
  byId('cancel-edit').onclick();
  assert.equal(action.querySelector('span').textContent, 'Add task');
  action.onclick();
  assert.equal(focus(), title);
  assert.equal(title.value, '');
  assert.equal(draftWeek.value, '2026-W52');
  assert.deepEqual(store.read(), [task]);
});

test('cancel and save update focus and weekly hours; combined filters leave the CSV intact', async t => {
  const { saved, byId, list, clickEdit, focus, submit } = await openPage(t, [
    kickoff, { ...archive, title: 'Review, "Q4"\narchive' }, { ...kickoff, week: '2026-W51' },
  ]);
  const [first, second] = saved;
  clickEdit(first.id);
  byId('estimate-input').value = 40;
  byId('cancel-edit').onclick();
  assert.equal(focus(), list.children[0].querySelector('.edit-button'));
  assert.equal(byId('team-capacity').dataset.load, '9');
  clickEdit(first.id);
  byId('status-input').value = 'done';
  submit();
  assert.equal(list.children[0].dataset.taskId, first.id);
  assert.equal(list.children[0].querySelector('.task-status').textContent, 'Done');
  assert.match(byId('notice').textContent, /Updated.*Kickoff.*2026-W50/);

  const search = byId('search-input');
  search.value = 'kIck';
  search.oninput();
  for (const [id, value] of [['filter-assignee', 'Alex'], ['filter-status', 'done']]) {
    byId(id).value = value;
    byId(id).onchange();
  }
  assert.deepEqual(list.children.map(card => card.dataset.taskId), [first.id]);
  assert.equal(byId('people').children.find(row => row.dataset.person === 'Mei').dataset.load, '6');
  assert.equal(byId('team-capacity').dataset.load, '6');
  byId('filter-status').value = 'active';
  byId('filter-status').onchange();
  assert.equal(list.children.length, 0);

  let filename, blob;
  document.body = { append() {} };
  document.createElement = tag => {
    assert.equal(tag, 'a');
    return { click() { filename = this.download; blob = resolveObjectURL(this.href); }, remove() {} };
  };
  byId('export-csv').onclick();
  assert.equal(filename, 'weekcraft-2026-W50.csv');
  const expectedCsv = 'id,title,assignee,week,estimate,status\r\n' +
    first.id + ',Kickoff,Alex,2026-W50,3,done\r\n' +
    second.id + ',"Review, ""Q4""\narchive",Mei,2026-W50,6,planned\r\n';
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), Buffer.from(expectedCsv, 'utf8'));
  t.mock.timers.tick(1000);
  byId('clear-filters').onclick();
  assert.deepEqual(list.children.map(card => card.dataset.taskId), [first.id, second.id]);
});
