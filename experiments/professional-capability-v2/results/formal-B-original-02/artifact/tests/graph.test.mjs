import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fixture, request } from './helpers.mjs'

test('self-links, indirect cycles and dangling references fail without changing the graph', t => {
  const store = join(fixture(t), 'store.json')
  request(store, { action: 'add', title: 'Self', dependsOn: ['I0001'] }, 'DEPENDENCY_CYCLE')
  request(store, { action: 'add', title: 'Missing', dependsOn: ['I0099'] }, 'NOT_FOUND')
  const c = request(store, { action: 'add', title: 'C' })
  assert.equal(c.id, 'I0001')
  const b = request(store, { action: 'add', title: 'B', dependsOn: [c.id] })
  const a = { id: 'I0003', title: 'A', status: 'in_progress', priority: 'high', dependsOn: [b.id] }
  assert.deepEqual(request(store, { action: 'add', title: a.title, status: a.status, priority: a.priority, dependsOn: a.dependsOn }), a)

  const saved = readFileSync(store)
  for (const [id, dependsOn, code] of [
    [a.id, [a.id], 'DEPENDENCY_CYCLE'],
    [b.id, [a.id], 'DEPENDENCY_CYCLE'],
    [c.id, [a.id], 'DEPENDENCY_CYCLE'],
    [b.id, ['I0099'], 'NOT_FOUND'],
  ]) {
    request(store, { action: 'update', id, changes: { dependsOn } }, code)
    assert.deepEqual(readFileSync(store), saved)
  }
  assert.deepEqual(request(store, { action: 'export' }), { version: 1, nextId: 4, issues: [c, b, a] })
})

test('completion and reopening check each prerequisite and each completed dependent', t => {
  const store = join(fixture(t), 'store.json')
  const update = (id, changes, error) => request(store, { action: 'update', id, changes }, error)
  const first = request(store, { action: 'add', title: 'First' })
  const second = request(store, { action: 'add', title: 'Second', status: 'in_progress' })
  const dependsOn = [first.id, second.id]
  const child = request(store, { action: 'add', title: 'Child', dependsOn })
  const childList = { action: 'list', query: 'child' }
  request(store, { action: 'add', title: 'Too soon', status: 'done', dependsOn }, 'BLOCKED')
  update(child.id, { status: 'done' }, 'BLOCKED')
  update(first.id, { status: 'done' })
  assert.deepEqual(request(store, childList), [{ ...child, blocked: true }])
  update(child.id, { status: 'done' }, 'BLOCKED')
  update(second.id, { status: 'done' })
  assert.deepEqual(request(store, childList), [{ ...child, blocked: false }])
  update(child.id, { status: 'done' })
  const unfinished = request(store, { action: 'add', title: 'Unfinished' })
  update(child.id, { dependsOn: [unfinished.id] }, 'BLOCKED')
  for (const status of ['open', 'in_progress']) update(second.id, { status }, 'BLOCKED')
  const items = request(store, { action: 'export' }).issues
  assert.deepEqual(items.slice(0, 3), [first, second, child].map(issue => ({ ...issue, status: 'done' })))
  update(child.id, { status: 'open' })
  update(second.id, { status: 'in_progress' })
  assert.deepEqual(request(store, childList), [{ ...child, blocked: true }])
  const cleared = { ...child, dependsOn: [] }
  assert.deepEqual(update(child.id, { dependsOn: [] }), cleared)
  assert.deepEqual(request(store, childList), [{ ...cleared, blocked: false }])
})

test('deletion requires removing every incoming reference and preserves outgoing dependencies', t => {
  const store = join(fixture(t), 'store.json')
  const base = request(store, { action: 'add', title: 'Base' })
  const left = request(store, { action: 'add', title: 'Left', dependsOn: [base.id] })
  const right = request(store, { action: 'add', title: 'Right', dependsOn: [base.id, left.id] })
  const del = (id, error) => request(store, { action: 'delete', id }, error)
  del(base.id, 'REFERENCED')
  assert.deepEqual(request(store, { action: 'update', id: left.id, changes: { dependsOn: [] } }), { ...left, dependsOn: [] })
  del(base.id, 'REFERENCED')
  assert.deepEqual(del(right.id), { deleted: right.id })
  del(right.id, 'NOT_FOUND')
  assert.deepEqual(request(store, { action: 'export' }).issues, [base, { ...left, dependsOn: [] }])
  assert.deepEqual(del(base.id), { deleted: base.id })
})

test('long dependency chains can be read and checked for cycles across the entire chain', t => {
  const store = join(fixture(t), 'store.json')
  const size = 12000
  const id = n => 'I' + String(n).padStart(4, '0')
  const issues = Array.from({ length: size }, (_, index) => ({
    id: id(index + 1), title: 'Issue ' + (index + 1), status: 'open', priority: 'normal',
    dependsOn: index + 1 === size ? [] : [id(index + 2)],
  }))
  const bytes = JSON.stringify({ version: 1, nextId: size + 1, issues })
  writeFileSync(store, bytes)
  assert.deepEqual(request(store, { action: 'list', query: 'Issue 12000' }), [{ ...issues.at(-1), blocked: false }])
  request(store, { action: 'update', id: id(size), changes: { dependsOn: [id(1)] } }, 'DEPENDENCY_CYCLE')
  assert.equal(readFileSync(store, 'utf8'), bytes)
})
