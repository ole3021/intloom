import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_WEEK, createRepository } from '../planner.js'

// Exercise the application's event handlers in Node with just the DOM methods they use.
function element() {
  const parts = new Map()
  const listeners = new Map()
  return {
    value: '', dataset: {}, style: {}, children: [],
    addEventListener(type, callback) { listeners.set(type, callback) },
    dispatch(type, event) { return listeners.get(type)(event) },
    querySelector(selector) {
      if (selector === '[aria-invalid="true"]') return null
      if (!parts.has(selector)) parts.set(selector, element())
      return parts.get(selector)
    },
    replaceChildren(...children) { this.children = children },
    focus() {}, setAttribute() {}, scrollIntoView() {},
  }
}

test('returning from an edit restores the pending new task and keeps the saved records independent', async t => {
  const page = element()
  const byId = id => page.querySelector('#' + id)
  const form = byId('task-form')
  const defaults = { title: '', assignee: 'Alex', estimate: '', week: DEFAULT_WEEK, status: 'planned' }
  const controls = Object.fromEntries(Object.keys(defaults).map(name => [name, element()]))
  const fill = values => {
    for (const [name, value] of Object.entries(values)) controls[name].value = value
  }
  const read = () => Object.fromEntries(Object.entries(controls).map(([name, control]) => [name, control.value]))
  form.elements = { ...controls, namedItem: name => controls[name] }
  form.reset = () => fill(defaults)
  form.closest = () => page
  form.reset()
  byId('filter-assignee').value = 'all'
  byId('filter-status').value = 'all'
  for (const id of ['person-template', 'task-template']) {
    byId(id).content = { firstElementChild: { cloneNode: element } }
  }

  const entries = new Map()
  const localStorage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) }
  const repo = createRepository(localStorage)
  repo.save({ ...defaults, title: 'Launch review', estimate: 6 })
  const saved = repo.save({ ...defaults, title: 'Release notes', estimate: 2 })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'FormData', function (source) {
    assert.equal(source, form)
    return Object.entries(read())
  })
  Object.assign(globalThis, {
    document: { getElementById: byId },
    window: { localStorage, addEventListener() {}, confirm: () => true },
  })
  t.after(() => { delete globalThis.document; delete globalThis.window })
  await import('../app.js')

  const list = byId('task-list')
  function rowAction(id, action) {
    const row = list.children.find(item => item.dataset.taskId === id)
    assert.ok(row)
    const button = { dataset: { testid: action }, closest: () => row }
    return list.dispatch('click', { target: { closest: () => button } })
  }
  const cancel = () => byId('cancel-edit').dispatch('click')
  const submit = () => form.dispatch('submit', { preventDefault() {} })
  const draft = { title: '  Finish the new brief\nfor review ', estimate: '3.50', assignee: 'Mei', week: '2026-W52', status: 'active' }
  fill(draft)
  await rowAction(saved[0].id, 'edit-task')
  assert.equal(controls.title.value, saved[0].title)
  fill({ title: 'Abandoned edit', estimate: '7' })
  await rowAction(saved[1].id, 'edit-task')
  cancel()
  assert.deepEqual(read(), draft)
  assert.deepEqual(repo.read(), saved)
  assert.equal(byId('cancel-edit').hidden, true)

  await rowAction(saved[0].id, 'edit-task')
  fill({ estimate: '22' })
  await submit()
  assert.deepEqual(read(), draft)
  assert.deepEqual(repo.read()[0], { ...saved[0], estimate: 22 })
  await rowAction(saved[1].id, 'edit-task')
  await rowAction(saved[1].id, 'delete-task')
  assert.deepEqual(read(), draft)
  await submit()
  const records = repo.read()
  assert.equal(records.length, 2)
  assert.deepEqual(records[1], { ...draft, id: records[1].id, title: draft.title.trim(), estimate: 3.5 })
  assert.deepEqual(read(), defaults)

  await rowAction(saved[0].id, 'edit-task')
  byId('next-week').dispatch('click')
  cancel()
  assert.deepEqual(read(), { ...defaults, week: '2026-W51' })
})
