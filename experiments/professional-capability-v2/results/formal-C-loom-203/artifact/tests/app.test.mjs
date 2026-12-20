import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { DEFAULT_WEEK, loadTasks, saveTask } from '../planner.js'

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
const defaults = { title: '', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '', status: 'planned' }
const base = { ...defaults, title: 'Review the brief', estimate: 24, status: 'active' }

// Supply the DOM operations used by app.js so Node can drive its installed
// listeners and inspect the text, attributes and Blob they produce.
class Control extends EventTarget {
  value = ''
  textContent = ''
  dataset = new Proxy({}, {
    set(object, key, value) {
      object[key] = String(value)
      return true
    }
  })
  style = {}
  children = []
  classList = { toggle() {} }
  setAttribute(name, value) { this[name] = value }
  focus() { document.activeElement = this }
  click() { this.dispatchEvent(new Event('click')) }
  replaceChildren(...children) { this.children = children }
  append(child) { this.children.push(child) }
}

function template(parts) {
  function cloneNode() {
    const children = new Map(parts.map(part => [part, new Control()]))
    const row = new Control()
    row.querySelector = selector => children.get(selector)
    return row
  }
  return { firstElementChild: { cloneNode } }
}

async function openPlanner(t, initialTasks) {
  const elements = new Map([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => [id, new Control()]))
  const byId = id => elements.get(id)
  const form = byId('task-form')
  const fields = Object.fromEntries(Object.keys(defaults).map(name => [name, byId(name + '-input')]))
  const fill = values => {
    for (const [name, value] of Object.entries(values)) fields[name].value = String(value)
  }
  form.elements = fields
  form.reset = () => fill(defaults)
  form.querySelectorAll = () => []
  byId('filter-assignee').value = byId('filter-status').value = 'all'
  byId('person-template').content = template(['.avatar', '.person-name', '.person-hours', '.meter > span', '.person-state'])
  const taskPart = name => `[data-testid="${name}"]`
  byId('task-template').content = template(['task-title', 'task-assignee', 'task-estimate', 'task-status', 'edit-task', 'delete-task'].map(taskPart))

  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const records = initialTasks.map(task => saveTask(storage, task).task)
  const downloads = []
  const document = {
    getElementById: byId,
    querySelectorAll: () => [],
    createElement: () => new Control(),
    body: { append(link) {
      link.addEventListener('click', () => downloads.push({ filename: link.download, blob: resolveObjectURL(link.href) }))
      link.remove = () => URL.revokeObjectURL(link.href)
    } }
  }
  const NativeFormData = globalThis.FormData
  const window = Object.assign(new EventTarget(), { localStorage: storage })
  class TestFormData extends NativeFormData {
    constructor(form) {
      super()
      for (const [key, field] of Object.entries(form.elements)) this.append(key, field.value)
    }
  }
  Object.assign(globalThis, { document, window, FormData: TestFormData })
  t.after(() => {
    globalThis.FormData = NativeFormData
    delete globalThis.document
    delete globalThis.window
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await import('../app.js?test=' + encodeURIComponent(t.name))
  return {
    byId, form, fields, fill, records, storage, downloads,
    cards: () => byId('tasks').children,
    edit: index => byId('tasks').children[index].querySelector(taskPart('edit-task')).click(),
    submit: () => form.dispatchEvent(new Event('submit', { cancelable: true }))
  }
}

test('cancelling a saved task edit restores the complete add draft and preserves the saved record', async t => {
  const app = await openPlanner(t, [base, { ...base, title: 'Proof the cover' }])
  const draft = { title: '  Budget for kickoff  ', estimate: '3.5', week: '2026-W51', assignee: 'Mei', status: 'active' }
  app.fill(draft)
  app.edit(0)
  assert.equal(app.fields.title.value, base.title)
  app.edit(1)
  app.fill({ title: 'Unsubmitted edit', estimate: '6' })
  app.byId('cancel-edit').click()
  assert.deepEqual(Object.fromEntries(new FormData(app.form)), draft)
  assert.equal(app.byId('editor-heading').textContent, 'Add task')
  assert.equal(app.byId('cancel-edit').hidden, true)
  assert.equal(document.activeElement, app.cards()[1].querySelector('[data-testid="edit-task"]'))
  assert.deepEqual(loadTasks(app.storage), app.records)
  app.submit()
  const tasks = loadTasks(app.storage)
  assert.deepEqual(tasks.slice(0, 2), app.records)
  assert.deepEqual(tasks[2], { ...draft, id: tasks[2].id, title: draft.title.trim(), estimate: 3.5 })
  assert.equal(app.fields.title.value, '')
})

test('clicking Edit again focuses the open draft and keeps the changed title and estimate', async t => {
  const app = await openPlanner(t, [{ ...base, title: 'Budget review', estimate: 3 }])
  app.edit(0)
  const changes = { title: 'Budget review with finance', estimate: '4.5' }
  app.fill(changes)
  app.fields.estimate.focus()
  app.edit(0)
  assert.equal(document.activeElement, app.fields.title)
  assert.equal(app.fields.title.value, changes.title)
  assert.equal(app.fields.estimate.value, changes.estimate)
  assert.deepEqual(loadTasks(app.storage), app.records)
  app.submit()
  assert.deepEqual(loadTasks(app.storage), [{ ...app.records[0], title: changes.title, estimate: 4.5 }])
})

test('capacity text and data attributes distinguish exactly full from one quadrillionth of an hour over', async t => {
  const app = await openPlanner(t, [base, { ...base, assignee: 'Mei', estimate: 20 }, { ...base, assignee: 'Sam', estimate: 16 }])
  const alex = () => app.byId('people').children.find(row => row.dataset.testid === 'capacity-Alex')
  const team = app.byId('team-capacity')
  function checkPerson(load, overloaded, state) {
    assert.equal(alex().dataset.load, load)
    assert.equal(alex().dataset.capacity, '24')
    assert.equal(alex().dataset.overloaded, overloaded)
    assert.equal(alex().querySelector('.person-hours').textContent, load + ' / 24 h')
    assert.equal(alex().querySelector('.person-state').textContent, state)
  }
  function checkTeam(load, overloaded, state) {
    assert.equal(team.dataset.load, load)
    assert.equal(team.dataset.capacity, '60')
    assert.equal(team.dataset.overloaded, overloaded)
    assert.equal(String(app.byId('team-load').textContent), load)
    assert.equal(app.byId('team-availability').textContent, state)
  }
  checkPerson('24', 'false', 'At capacity')
  checkTeam('60', 'false', 'At capacity')
  app.fill({ ...base, title: 'Final check', estimate: '1e-15' })
  app.submit()
  checkPerson('24.000000000000001', 'true', '1e-15 h over')
  checkTeam('60.000000000000001', 'true', '1e-15 h over capacity')
})

test('after a saved edit, combined filters narrow the cards while capacity and CSV cover the full week', async t => {
  const app = await openPlanner(t, [
    base, { ...base, title: 'Budget, "approved"\nfor press', assignee: 'Mei', status: 'done' },
    { ...base, title: 'Budget kickoff', estimate: 30 },
    { ...base, title: 'Proof the cover', assignee: 'Mei', estimate: 2 },
    { ...base, title: 'Budget follow-up', assignee: 'Mei', week: '2026-W51' }
  ])
  app.edit(0)
  app.fill({ title: 'Budget review', assignee: 'Mei', estimate: '3.5' })
  app.submit()
  const visibleIds = () => app.cards().map(card => card.dataset.taskId)
  const capacities = () => {
    const totals = {}
    for (const { dataset } of app.byId('people').children) {
      totals[dataset.person] = [dataset.load, dataset.capacity, dataset.overloaded]
    }
    const team = app.byId('team-capacity').dataset
    totals.team = [team.load, team.capacity]
    return totals
  }
  const before = { ids: visibleIds(), capacity: capacities() }
  assert.deepEqual(before.ids, app.records.slice(0, 4).map(task => task.id))
  assert.deepEqual(before.capacity, {
    Alex: ['30', '24', 'true'], Mei: ['5.5', '20', 'false'], Sam: ['0', '16', 'false'], team: ['35.5', '60']
  })
  for (const [id, value, event] of [
    ['search-input', 'BuDgEt', 'input'], ['filter-assignee', 'Mei', 'change'], ['filter-status', 'active', 'change']
  ]) {
    app.byId(id).value = value
    app.byId(id).dispatchEvent(new Event(event))
  }
  const after = { ids: visibleIds(), capacity: capacities() }
  assert.deepEqual(after.ids, [app.records[0].id])
  assert.deepEqual(after.capacity, before.capacity)
  t.diagnostic(JSON.stringify({ before, after }))
  assert.equal(app.cards()[0].querySelector('[data-testid="task-title"]').textContent, 'Budget review')
  app.byId('export-csv').click()
  assert.equal(app.downloads.length, 1)
  assert.equal(app.downloads[0].filename, 'weekcraft-2026-W50.csv')
  assert.equal(await app.downloads[0].blob.text(),
    'id,title,assignee,week,estimate,status\r\n' +
    app.records[0].id + ',Budget review,Mei,2026-W50,3.5,active\r\n' +
    app.records[1].id + ',"Budget, ""approved""\nfor press",Mei,2026-W50,24,done\r\n' +
    app.records[2].id + ',Budget kickoff,Alex,2026-W50,30,active\r\n' +
    app.records[3].id + ',Proof the cover,Mei,2026-W50,2,active\r\n')
})
