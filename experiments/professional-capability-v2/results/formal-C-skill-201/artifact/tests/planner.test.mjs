import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, adjacentWeek, capacityForWeek,
  createRepository, filterTasks, validateTask, weekCsv, weekDateRange, weekMonday, weekTasks,
} from '../planner.js'

const week = DEFAULT_WEEK
const next = '2026-W51'
const draft = (changes = {}) => ({
  title: 'Design review', assignee: 'Alex', week, estimate: 2, status: 'planned', ...changes,
})

function memoryStorage() {
  const entries = new Map()
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
  }
}

function fixture() {
  const repo = createRepository(memoryStorage())
  for (const task of [
    draft({ title: 'Prepare launch', estimate: 20 }),
    draft({ title: 'Launch review', estimate: 6, status: 'active' }),
    draft({ title: 'Review notes', estimate: 3, status: 'done' }),
    draft({ title: 'Design review', assignee: 'Mei', estimate: 20, status: 'active' }),
    draft({ title: 'Review release', assignee: 'Sam', week: next, estimate: 8 }),
  ]) repo.save(task)
  return repo
}

test('starts with an empty collection and an available 60-hour team in week 50', () => {
  assert.equal(week, '2026-W50')
  const repo = createRepository(memoryStorage())
  assert.deepEqual(repo.read(), [])
  const { load, capacity, people } = capacityForWeek(repo.read(), week)
  assert.equal(load, 0)
  assert.equal(capacity, 60)
  assert.deepEqual(people.map(p => [p.name, p.capacity, p.load, p.balance, p.overloaded]), [
    ['Alex', 24, 0, 24, false], ['Mei', 20, 0, 20, false], ['Sam', 16, 0, 16, false],
  ])
})

test('trims title boundaries and preserves interior whitespace, punctuation and newlines', () => {
  for (const title of ['X', 'a'.repeat(120), '📝'.repeat(120), 'Plan, "review"\nnext  steps']) {
    assert.equal(validateTask(draft({ title: '  ' + title + '\t ' })).title, title)
  }
  for (const title of [undefined, '', ' \r\n\t', 'x'.repeat(121)]) {
    assert.throws(() => validateTask(draft({ title })), e => e instanceof FieldError && e.field === 'title')
  }
})

test('accepts finite numeric estimates in (0, 80] including fractions and exponents', () => {
  for (const estimate of [0.5, '0.05', '8e-3', 80, '80.0']) {
    assert.equal(validateTask(draft({ estimate })).estimate, Number(estimate))
  }
  for (const estimate of ['', ' ', 0, '-0', -1, 80.01, '81', Infinity, NaN, 'slow', null, undefined]) {
    assert.throws(() => validateTask(draft({ estimate })), e => e.field === 'estimate')
  }
})

test('validates assignee, status and the ISO week including 53-week years', () => {
  for (const [field, value] of [
    ['assignee', 'Alexandra'], ['assignee', 'constructor'], ['status', 'waiting'],
    ['week', ''], ['week', '2026-W00'], ['week', '2026-W54'], ['week', '2025-W53'],
    ['week', '2026-50'], ['week', '0000-W01'], ['week', '2026-W5'], ['week', null],
  ]) {
    assert.throws(() => validateTask(draft({ [field]: value })), e => e.field === field)
  }
  assert.equal(validateTask(draft({ week: '2026-W53' })).week, '2026-W53')
})

test('week navigation and labels handle ISO years crossing calendar years', () => {
  assert.equal(weekMonday(week).toISOString(), '2026-12-07T00:00:00.000Z')
  assert.match(weekDateRange(week), /December 7.*13, 2026/)
  assert.equal(adjacentWeek('2026-W53', 1), '2027-W01')
  assert.equal(adjacentWeek('2027-W01', -1), '2026-W53')
  assert.equal(adjacentWeek('2025-W52', 1), '2026-W01')
  assert.equal(weekMonday('2026-W01').toISOString(), '2025-12-29T00:00:00.000Z')
  assert.equal(adjacentWeek('0001-W01', -1), '0001-W01')
  for (const sample of ['2025-W01', '2004-W53', week, '0099-W50']) {
    assert.equal(adjacentWeek(adjacentWeek(sample, -1), 1), sample)
  }
})

test('edits and deletes persist with stable IDs across real Node localStorage sessions', t => {
  const directory = mkdtempSync(join(process.cwd(), '.weekcraft-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'tasks.db')
  const run = code => {
    const moduleUrl = new URL('../planner.js', import.meta.url).href
    const preamble = 'import { createRepository } from ' + JSON.stringify(moduleUrl) + '; const repo = createRepository(localStorage);'
    return JSON.parse(execFileSync(process.execPath, [
      '--disable-warning=ExperimentalWarning', '--localstorage-file=' + file, '--input-type=module', '-e', preamble + code,
    ], { encoding: 'utf8' }))
  }
  const [original] = run('console.log(JSON.stringify(repo.save(' + JSON.stringify(draft({ title: '  Ship  ' })) + ')))')
  assert.ok(original.id)
  assert.equal(original.title, 'Ship')
  const moved = draft({ title: 'Edited', week: next, assignee: 'Sam', estimate: 4, status: 'active' })
  run('console.log(JSON.stringify(repo.save(' + JSON.stringify(moved) + ', repo.read()[0].id)))')
  assert.deepEqual(run('console.log(JSON.stringify(repo.read()))'), [{ id: original.id, ...moved }])
  run('console.log(JSON.stringify(repo.remove(repo.read()[0].id)))')
  assert.deepEqual(run('console.log(JSON.stringify(repo.read()))'), [])
})

test('fresh IDs, validation and abandoned drafts preserve previously saved work', () => {
  const store = memoryStorage()
  const repo = createRepository(store)
  const firstId = repo.save(draft())[0].id
  const saved = repo.save(draft())
  assert.notEqual(saved[1].id, firstId)
  const untouched = store.getItem(STORAGE_KEY)
  const editing = repo.read()[0]
  Object.assign(editing, { title: 'Unsaved draft', assignee: 'Sam', week: next, estimate: 4 })
  assert.equal(store.getItem(STORAGE_KEY), untouched)
  assert.throws(() => repo.save({ ...editing, estimate: 0 }, firstId), FieldError)
  assert.throws(() => repo.save(draft({ title: '  ' })), FieldError)
  assert.throws(() => repo.save(draft(), 'missing'), /removed/)
  assert.throws(() => repo.remove('missing'), /removed/)
  assert.equal(store.getItem(STORAGE_KEY), untouched)
  assert.deepEqual(repo.read(), saved)
})

test('a failed storage write leaves the stored collection intact', () => {
  const store = memoryStorage()
  const repo = createRepository(store)
  const saved = repo.save(draft())
  store.setItem = () => { throw new Error('Quota exceeded') }
  assert.throws(() => repo.save(draft(), saved[0].id), /Quota/)
  assert.throws(() => repo.remove(saved[0].id), /Quota/)
  assert.deepEqual(repo.read(), saved)
})

test('a damaged collection is preserved when a subsequent save is attempted', () => {
  const store = memoryStorage()
  const repo = createRepository(store)
  for (const bad of ['{', '{}', '[{"id":"old"}]', '[null]']) {
    store.setItem(STORAGE_KEY, bad)
    assert.throws(() => repo.save(draft()), /could not be read/)
    assert.equal(store.getItem(STORAGE_KEY), bad)
  }
})

test('intersecting display filters leave weekly capacity, done tasks and other weeks intact', () => {
  const repo = fixture()
  const all = repo.read()
  const weekly = weekTasks(all, week)
  const summary = capacityForWeek(all, week)
  assert.deepEqual(summary.people.map(p => [p.name, p.load, p.balance, p.overloaded]), [
    ['Alex', 26, -2, true], ['Mei', 20, 0, false], ['Sam', 0, 16, false],
  ])
  assert.equal(summary.load, 46)
  assert.deepEqual(filterTasks(weekly, { query: 'rEvIeW', assignee: 'Alex', status: 'active' }).map(t => t.title), ['Launch review'])
  assert.deepEqual(filterTasks(weekly, { query: 'rEvIeW', assignee: 'Sam', status: 'active' }), [])
  assert.deepEqual(filterTasks(weekly, { query: 'Review', assignee: 'Alex', status: 'done' }).map(t => t.title), ['Review notes'])
  assert.equal(filterTasks(weekly).length, 4)
  assert.deepEqual(capacityForWeek(repo.read(), week), summary)
  assert.equal(weekTasks(all, next).length, 1)
  assert.equal(capacityForWeek(all, next).load, 8)
})

test('moving, finishing and deleting a task recomputes both weeks without changing its ID', () => {
  const repo = fixture()
  const original = repo.read().find(t => t.title === 'Launch review')
  const moved = { ...original, assignee: 'Sam', week: next, estimate: 4 }
  let all = repo.save(moved, original.id)
  assert.deepEqual(weekTasks(all, next).find(t => t.id === original.id), moved)
  assert.equal(capacityForWeek(all, week).load, 40)
  assert.equal(capacityForWeek(all, next).load, 12)
  all = repo.save({ ...moved, status: 'done' }, original.id)
  assert.equal(capacityForWeek(all, next).load, 8)
  all = repo.remove(original.id)
  assert.equal(all.length, 4)
  assert.equal(all.some(t => t.id === original.id), false)
})

test('fractional hours avoid display noise and false overload at equality', () => {
  const tasks = [23.7, 0.1, 0.2].map(estimate => draft({ estimate }))
  const alex = capacityForWeek(tasks, week).people[0]
  assert.deepEqual([alex.load, alex.balance, alex.overloaded], [24, 0, false])
  tasks.push(draft({ estimate: 0.0000001 }))
  const extra = capacityForWeek(tasks, week).people[0]
  assert.deepEqual([extra.load, extra.balance, extra.overloaded], [24.0000001, -0.0000001, true])
})

test('capacity remains exact above and below the limit across different decimal scales', () => {
  const repo = createRepository(memoryStorage())
  const [first] = repo.save(draft({ estimate: 24, status: 'active' }))
  repo.save(draft({ estimate: '1e-15', status: 'active' }))
  repo.save(draft({ estimate: 20, assignee: 'Mei' }))
  let summary = capacityForWeek(repo.read(), week)
  assert.equal(summary.people[0].loadText, '24.000000000000001')
  assert.equal(summary.people[0].balance, -1e-15)
  assert.equal(summary.people[0].overloaded, true)
  assert.equal(summary.loadText, '44.000000000000001')

  repo.save({ ...first, estimate: 23.999999999999996 }, first.id)
  summary = capacityForWeek(repo.read(), week)
  assert.equal(summary.people[0].balance, 3e-15)
  assert.equal(summary.people[0].balanceLabel, '0.000000000000003 h available')
  assert.equal(summary.people[0].overloaded, false)
  assert.equal(summary.loadText, '43.999999999999997')
})

// An independent CSV reader lets the round-trip assertion inspect embedded record separators.
function parseCsv(source) {
  const records = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (c === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++ }
      else quoted = !quoted
    } else if (c === ',' && !quoted) {
      row.push(cell)
      cell = ''
    } else if (c === '\r' && !quoted) {
      assert.equal(source[++i], '\n')
      row.push(cell)
      records.push(row)
      row = []
      cell = ''
    } else {
      cell += c
    }
  }
  assert.equal(quoted, false, 'CSV fields must close')
  records.push([...row, cell])
  return records
}

test('CSV round trips every weekly task, quotes, CR, LF, commas and stable IDs with filters active', () => {
  const repo = fixture()
  const title = 'Plan, "review"\nnext steps\rnotes\r\nfinish'
  const all = repo.save(draft({ title, status: 'done' }))
  const weekly = weekTasks(all, week)
  assert.equal(filterTasks(weekly, { query: title, assignee: 'Sam' }).length, 0)
  const csv = weekCsv(all, week)
  const columns = ['id', 'title', 'assignee', 'week', 'estimate', 'status']
  assert.ok(csv.startsWith(columns.join(',') + '\r\n'))
  assert.deepEqual(parseCsv(csv), [columns, ...weekly.map(task => columns.map(key => String(task[key])))])
  assert.ok(csv.includes('"Plan, ""review""\nnext steps\rnotes\r\nfinish"'))
  assert.equal(weekCsv(all, '2026-W52'), columns.join(','))
})
