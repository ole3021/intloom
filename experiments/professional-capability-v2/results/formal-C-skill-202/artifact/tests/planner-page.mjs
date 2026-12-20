import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { DEFAULT_WEEK } from '../planner.js';
import { STORAGE_KEY, readTasks, saveTask } from '../storage.js';

// Small adapters for running app.js handlers in Node. Rendering and native
// interactions are checked separately by the parent browser harness.
class Element {
  value = '';
  dataset = {};
  style = {};
  classList = { toggle() {} };
  children = [];
  attributes = new Map();
  descendants = new Map();
  listeners = new Map();

  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  fire(type, target = this) {
    for (const callback of this.listeners.get(type) ?? []) callback({ target, preventDefault() {} });
  }
  querySelector(selector) {
    if (!this.descendants.has(selector)) this.descendants.set(selector, new Element());
    return this.descendants.get(selector);
  }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  focus() { document.activeElement = this; }
}

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let session = 0;

export async function openPlanner(t, initialTasks = []) {
  const nodes = new Map([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => [id, new Element()]));
  const node = id => nodes.get(id);
  const form = node('task-form');
  const defaults = { title: '', assignee: 'Alex', estimate: '', week: DEFAULT_WEEK, status: 'planned' };
  const fields = Object.fromEntries(Object.keys(defaults).map(name => [name, node(name + '-input')]));
  form.elements = { ...fields, namedItem: name => fields[name] };
  form.reset = () => {
    for (const [name, value] of Object.entries(defaults)) fields[name].value = value;
  };
  form.querySelectorAll = selector => {
    assert.equal(selector, '[aria-invalid]');
    return Object.values(fields).filter(field => field.hasAttribute('aria-invalid'));
  };
  form.reset();
  node('filter-status').value = node('filter-assignee').value = 'all';
  for (const template of ['person-template', 'task-template']) {
    node(template).content = { firstElementChild: { cloneNode: () => new Element() } };
  }

  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const records = initialTasks.map(task => saveTask(storage, task).task);
  const downloads = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const nativeFormData = globalThis.FormData;
  globalThis.FormData = class extends Map {
    constructor(source) {
      assert.equal(source, form);
      super(Object.entries(fields).map(([name, field]) => [name, String(field.value)]));
    }
  };
  globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
  globalThis.document = {
    getElementById: node,
    body: { append() {} },
    createElement(tag) {
      assert.equal(tag, 'a');
      return {
        click() { downloads.push({ filename: this.download, blob: resolveObjectURL(this.href) }); },
        remove() {},
      };
    },
  };
  t.after(() => {
    t.mock.timers.tick(5000);
    globalThis.FormData = nativeFormData;
    delete globalThis.window;
    delete globalThis.document;
  });
  await import('../app.js?session=' + ++session);

  function fill(draft) {
    for (const [name, value] of Object.entries(draft)) {
      const field = fields[name];
      field.value = value;
      field.fire('input');
      form.fire('input', field);
      field.fire('change');
      form.fire('change', field);
    }
  }
  function edit(id) {
    const card = node('task-list').children.find(row => row.dataset.taskId === id);
    assert.ok(card, 'Task to edit should be visible');
    const button = card.querySelector('[data-testid="edit-task"]');
    button.dataset.testid = 'edit-task';
    button.closest = selector => selector === 'button' ? button : card;
    node('task-list').fire('click', button);
  }
  async function submit() {
    form.fire('submit');
    // Queue behind the application's write and bound the wait for lock recovery.
    await navigator.locks.request(STORAGE_KEY, { signal: AbortSignal.timeout(1500) }, () => {});
  }
  return {
    node, fill, edit, submit, records, downloads,
    draft: () => Object.fromEntries(new FormData(form)),
    saved: () => readTasks(storage),
    click: id => node(id).fire('click'),
    loads: person => [
      node('capacity-strip').children.find(card => card.dataset.person === person).dataset.load,
      node('team-capacity').dataset.load,
    ],
  };
}
