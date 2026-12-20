import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, capacityForWeek, deleteTask, exportWeekCsv,
  filterTasks, loadTasks, saveTask, tasksInWeek, validateTask, weekStart
} from '../planner.js'

const base = { title: 'Review the brief', week: DEFAULT_WEEK, assignee: 'Alex', estimate: 2, status: 'planned' }
const otherWeek = '2026-W51'
const project = fileURLToPath(new URL('../', import.meta.url))

// A controllable Storage adapter permits quota failures at the commit boundary.
// The separate process test below also exercises Node's disk-backed Web Storage.
function memoryStorage() {
  const values = new Map()
  return {
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, String(value)) }
  }
}

test('a fresh collection opens empty in W50 with the fixed team limits', () => {
  const storage = memoryStorage()
  assert.equal(DEFAULT_WEEK, '2026-W50')
  assert.deepEqual(loadTasks(storage), [])
  assert.equal(storage.getItem(STORAGE_KEY), null)
  const summary = capacityForWeek([])
  assert.equal(summary.load, 0)
  assert.equal(summary.capacity, 60)
  assert.deepEqual(summary.people.map(p => [p.name, p.load, p.capacity, p.remaining, p.overloaded]), [
    ['Alex', 0, 24, 24, false], ['Mei', 0, 20, 20, false], ['Sam', 0, 16, 16, false]
  ])
})

test('saving normalizes a title and a numeric estimate, retaining internal line breaks', () => {
  const storage = memoryStorage()
  const { task } = saveTask(storage, { ...base, title: '   Review, "draft"\nnotes  ', estimate: '0.125' })
  assert.equal(task.title, 'Review, "draft"\nnotes')
  assert.equal(task.estimate, 0.125)
  assert.ok(task.id)
  assert.deepEqual(loadTasks(storage), [task])
})

test('title bounds are enforced after trimming, including Unicode titles', () => {
  for (const title of [' ', '\t\r\n', '', undefined, 'z'.repeat(121)]) {
    assert.throws(() => validateTask({ ...base, title }), { field: 'title' })
  }
  const longTitle = '🌿'.repeat(120)
  assert.equal(validateTask({ ...base, title: ' ' + longTitle + '\n' }).title, longTitle)
  assert.equal(validateTask({ ...base, title: ' A ' }).title, 'A')
})

test('estimates must be finite, strictly positive and at most 80', () => {
  for (const estimate of [null, undefined, '', '  ', 0, -0.25, 80.00001, NaN, Infinity, 'four', true, []]) {
    assert.throws(() => validateTask({ ...base, estimate }), { field: 'estimate' })
  }
  for (const estimate of ['0.01', 1, '2.75', 80, '1e-7']) {
    assert.equal(validateTask({ ...base, estimate }).estimate, Number(estimate))
  }
})

test('ISO weeks are checked against real calendar years, including new-year boundaries', () => {
  for (const week of ['', '2026-50', '2026-W5', '2026-W00', '2026-W54', '2025-W53', '0000-W01', ['2026-W50']]) {
    assert.throws(() => validateTask({ ...base, week }), { field: 'week' })
  }
  assert.equal(weekStart('2026-W50').toISOString().slice(0, 10), '2026-12-07')
  assert.equal(weekStart('2026-W01').toISOString().slice(0, 10), '2025-12-29')
  assert.equal(weekStart('2026-W53').toISOString().slice(0, 10), '2026-12-28')
  assert.equal(weekStart('0001-W01').toISOString().slice(0, 10), '0001-01-01')
})

test('only fixed roster members and named states pass validation', () => {
  for (const assignee of ['all', 'Bo', 'toString', ['Alex']]) {
    assert.throws(() => validateTask({ ...base, assignee }), { field: 'assignee' })
  }
  for (const status of ['all', '', 'open', 'Done']) {
    assert.throws(() => validateTask({ ...base, status }), { field: 'status' })
  }
  for (const assignee of ['Alex', 'Mei', 'Sam']) {
    for (const status of ['planned', 'active', 'done']) validateTask({ ...base, assignee, status })
  }
})

test('an invalid edit reports a field and leaves both the draft and collection intact', () => {
  const storage = memoryStorage()
  const { task } = saveTask(storage, base)
  const raw = storage.getItem(STORAGE_KEY)
  const draft = { ...task, title: '  Correct this later  ', estimate: -2 }
  assert.throws(() => saveTask(storage, draft, task.id), error => error instanceof FieldError && error.field === 'estimate')
  assert.equal(storage.getItem(STORAGE_KEY), raw)
  assert.equal(draft.title, '  Correct this later  ')
  assert.equal(draft.estimate, -2)
})

test('duplicate titles can be updated, reassigned, rescheduled and deleted individually', () => {
  const storage = memoryStorage()
  const first = saveTask(storage, base).task
  const second = saveTask(storage, base).task
  assert.notEqual(second.id, first.id)
  const saved = saveTask(storage, { ...second, assignee: 'Sam', week: otherWeek, status: 'active' }, second.id)
  assert.equal(saved.task.id, second.id)
  assert.deepEqual(saved.tasks[0], first)
  assert.deepEqual(loadTasks(storage), [first, { ...second, assignee: 'Sam', week: otherWeek, status: 'active' }])
  assert.deepEqual(deleteTask(storage, first.id), [saved.task])
  assert.deepEqual(loadTasks(storage), [saved.task])
})

test('edits read current storage and cannot resurrect a task already removed', () => {
  const storage = memoryStorage()
  const oldView = saveTask(storage, base).task
  const addedElsewhere = saveTask(storage, { ...base, week: otherWeek }).task
  saveTask(storage, { ...oldView, status: 'active' }, oldView.id)
  assert.deepEqual(loadTasks(storage)[1], addedElsewhere)
  deleteTask(storage, oldView.id)
  assert.throws(() => saveTask(storage, oldView, oldView.id), /removed/)
  assert.deepEqual(loadTasks(storage), [addedElsewhere])
})

test('a failed write preserves saved tasks and allows the same draft to be retried', () => {
  const storage = memoryStorage()
  const first = saveTask(storage, base).task
  const full = { ...storage, setItem() { throw new DOMException('Storage full', 'QuotaExceededError') } }
  const draft = { ...base, title: 'Try again' }
  assert.throws(() => saveTask(full, draft, first.id), { name: 'QuotaExceededError' })
  assert.throws(() => deleteTask(full, first.id), { name: 'QuotaExceededError' })
  assert.deepEqual(loadTasks(storage), [first])
  assert.equal(saveTask(storage, draft, first.id).task.title, 'Try again')
})

test('unreadable collections are preserved when another task is submitted', () => {
  const storage = memoryStorage()
  for (const invalid of ['{', '{}', '[null]', JSON.stringify([base]), JSON.stringify([{ id: 'x', ...base }, { id: 'x', ...base }])]) {
    storage.setItem(STORAGE_KEY, invalid)
    assert.throws(() => saveTask(storage, base), /could not be read/)
    assert.equal(storage.getItem(STORAGE_KEY), invalid)
  }
})

function examplePlan() {
  const storage = memoryStorage()
  const add = values => saveTask(storage, { ...base, ...values }).task
  add({ title: 'Research', estimate: 18, status: 'active' })
  const review = add({ title: 'Review proofs', estimate: 8 })
  add({ title: 'Review proofs', estimate: 30, status: 'done' })
  add({ title: 'Review proofs', assignee: 'Mei', estimate: 5, status: 'active' })
  add({ title: 'Next week', assignee: 'Sam', week: otherWeek, estimate: 3 })
  return { storage, review }
}

test('week, mixed-case substring, assignee and status combine without changing load', () => {
  const { storage, review } = examplePlan()
  const all = loadTasks(storage)
  const week = tasksInWeek(all, DEFAULT_WEEK)
  const summary = capacityForWeek(week)
  assert.deepEqual(summary.people.map(p => [p.load, p.overloaded, p.remaining]), [[26, true, -2], [5, false, 15], [0, false, 16]])
  assert.equal(summary.load, 31)
  assert.deepEqual(filterTasks(week, { search: 'ViEw', assignee: 'Alex', status: 'planned' }), [review])
  assert.deepEqual(filterTasks(week, { search: 'proofs', assignee: 'Sam', status: 'active' }), [])
  assert.equal(filterTasks(week, { search: '', assignee: 'all', status: 'all' }).length, 4)
  assert.deepEqual(capacityForWeek(week), summary)
  assert.deepEqual(loadTasks(storage), all)
})

test('edits cross the overload boundary, move hours between weeks and release done hours', () => {
  const { storage, review } = examplePlan()
  const summary = week => capacityForWeek(tasksInWeek(loadTasks(storage), week))
  const smaller = saveTask(storage, { ...review, estimate: 6 }, review.id).task
  assert.deepEqual(summary(DEFAULT_WEEK).people[0], { name: 'Alex', load: 24, capacity: 24, remaining: 0, overloaded: false })
  const moved = saveTask(storage, { ...smaller, week: otherWeek }, review.id).task
  assert.equal(summary(DEFAULT_WEEK).people[0].load, 18)
  assert.equal(summary(otherWeek).people[0].load, 6)
  assert.equal(summary(DEFAULT_WEEK).load, 23)
  assert.equal(summary(otherWeek).load, 9)
  saveTask(storage, { ...moved, status: 'done' }, review.id)
  assert.equal(summary(otherWeek).people[0].load, 0)
  assert.equal(summary(otherWeek).load, 3)
  assert.equal(filterTasks(tasksInWeek(loadTasks(storage), otherWeek), { status: 'done' })[0].id, review.id)
})

test('fractional hours do not introduce rounding artifacts at capacity', () => {
  const tasks = [0.1, 0.2].map(estimate => ({ ...base, estimate }))
  assert.equal(capacityForWeek(tasks).load, 0.3)
  tasks.push({ ...base, estimate: 23.7 })
  assert.equal(capacityForWeek(tasks).people[0].overloaded, false)
  tasks.push({ ...base, estimate: 1e-7 })
  assert.equal(capacityForWeek(tasks).people[0].remaining, -1e-7)
  assert.equal(capacityForWeek(tasks).people[0].overloaded, true)
})

test('a sub-precision increment contributes to each exact load and balance', () => {
  const tasks = [24, 1e-15].map(estimate => ({ ...base, status: 'active', estimate }))
  const summary = capacityForWeek(tasks)
  const alex = summary.people[0]
  assert.equal(String(alex.load), '24.000000000000001')
  assert.equal(alex.remaining, -1e-15)
  assert.equal(alex.overloaded, true)
  assert.equal(String(summary.load), '24.000000000000001')
  assert.equal(String(summary.remaining), '35.999999999999999')
  assert.equal(summary.overloaded, false)
})

test('CSV includes all selected-week fields with CRLF records and RFC4180 quoting', () => {
  const tasks = [
    { ...base, id: 'a', title: 'Brief, "revised"\nfor review', estimate: 0.25 },
    { ...base, id: 'b', title: 'Wrap\rup', assignee: 'Mei', status: 'done' },
    { ...base, id: 'c', week: otherWeek },
    { ...base, id: 'd', title: 'Plain text' }
  ]
  const header = 'id,title,assignee,week,estimate,status\r\n'
  const before = JSON.stringify(tasks)
  assert.equal(filterTasks(tasksInWeek(tasks, DEFAULT_WEEK), { status: 'active' }).length, 0)
  assert.equal(exportWeekCsv(tasks, DEFAULT_WEEK), header +
    'a,"Brief, ""revised""\nfor review",Alex,2026-W50,0.25,planned\r\n' +
    'b,"Wrap\rup",Mei,2026-W50,2,done\r\n' +
    'd,Plain text,Alex,2026-W50,2,planned\r\n')
  assert.equal(exportWeekCsv(tasks, '2027-W01'), header)
  assert.equal(JSON.stringify(tasks), before)
})

test('stable IDs and edits survive process restarts using real disk-backed localStorage', t => {
  const directory = mkdtempSync(join(project, '.weekcraft-storage-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  function run(code) {
    const output = execFileSync(process.execPath, [
      '--localstorage-file=' + join(directory, 'storage'), '--input-type=module', '-e',
      "import { saveTask, loadTasks, deleteTask } from './planner.js'\n" + code
    ], { cwd: project, encoding: 'utf8' })
    return JSON.parse(output)
  }
  const first = run(`console.log(JSON.stringify(saveTask(localStorage, ${JSON.stringify(base)}).task))`)
  assert.deepEqual(run('console.log(JSON.stringify(loadTasks(localStorage)))'), [first])
  const updated = run(`const [task] = loadTasks(localStorage)
    console.log(JSON.stringify(saveTask(localStorage, { ...task, status: 'done' }, task.id).task))`)
  assert.deepEqual(updated, { ...first, status: 'done' })
  assert.deepEqual(run('console.log(JSON.stringify(loadTasks(localStorage)))'), [updated])
  run(`console.log(JSON.stringify(deleteTask(localStorage, ${JSON.stringify(first.id)})))`)
  assert.deepEqual(run('console.log(JSON.stringify(loadTasks(localStorage)))'), [])
})
