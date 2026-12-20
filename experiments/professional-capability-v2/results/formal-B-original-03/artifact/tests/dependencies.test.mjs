import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import test from 'node:test'
import { expectRejection, freshStore, request } from './cli-helper.mjs'

test('self-edges, cycles and missing references fail while a shared prerequisite is valid', t => {
  const store = freshStore(t)
  request(store, { action: 'add', title: 'Self', dependsOn: ['I0001'] }, 'DEPENDENCY_CYCLE')
  const a = request(store, { action: 'add', title: 'A' })
  assert.equal(a.id, 'I0001')
  const b = { id: 'I0002', title: 'B', status: 'open', priority: 'high', dependsOn: [a.id] }
  assert.deepEqual(request(store, { action: 'add', title: 'B', priority: 'high', dependsOn: [a.id] }), b)
  const c = request(store, { action: 'add', title: 'C', dependsOn: [b.id] })
  for (const id of [a.id, b.id, c.id]) {
    expectRejection(store, { action: 'update', id: a.id, changes: { dependsOn: [id] } }, 'DEPENDENCY_CYCLE')
  }
  expectRejection(store, { action: 'add', title: 'Missing', dependsOn: ['I0999'] }, 'NOT_FOUND')
  expectRejection(store, { action: 'update', id: b.id, changes: { dependsOn: ['I0999'] } }, 'NOT_FOUND')

  const changes = { title: 'Other branch', status: 'in_progress', priority: 'low', dependsOn: [a.id] }
  const branch = { ...c, ...changes }
  assert.deepEqual(request(store, { action: 'update', id: c.id, changes }), branch)
  const leaf = request(store, { action: 'add', title: 'Leaf', dependsOn: [b.id, c.id] })
  assert.deepEqual(leaf.dependsOn, [b.id, c.id])
  assert.deepEqual(request(store, { action: 'export' }).issues, [a, b, branch, leaf])
  expectRejection(store, { action: 'update', id: a.id, changes: { dependsOn: [leaf.id] } }, 'DEPENDENCY_CYCLE')
  assert.deepEqual(request(store, { action: 'update', id: c.id, changes: { dependsOn: [] } }), { ...branch, dependsOn: [] })
})

test('a done issue requires completed dependencies on add, status change and dependency edits', t => {
  const store = freshStore(t)
  const a = request(store, { action: 'add', title: 'A' })
  const b = request(store, { action: 'add', title: 'B', dependsOn: [a.id] })
  const c = request(store, { action: 'add', title: 'C', status: 'in_progress', dependsOn: [a.id] })
  const change = (id, status) => ({ action: 'update', id, changes: { status } })
  expectRejection(store, { action: 'add', title: 'Premature', status: 'done', dependsOn: [a.id] }, 'BLOCKED')
  expectRejection(store, change(b.id, 'done'), 'BLOCKED')
  request(store, change(a.id, 'done'))
  request(store, change(b.id, 'done'))
  expectRejection(store, { action: 'update', id: b.id, changes: { dependsOn: [a.id, c.id] } }, 'BLOCKED')
  request(store, change(c.id, 'open'))
  for (const status of ['open', 'in_progress']) expectRejection(store, change(a.id, status), 'BLOCKED')
  request(store, change(b.id, 'open'))
  request(store, change(a.id, 'in_progress'))
  assert.deepEqual(request(store, { action: 'list', status: 'open' }), [
    { ...b, blocked: true }, { ...c, status: 'open', blocked: true }
  ])
})

test('a reference protects its target until the dependent is removed', t => {
  const store = freshStore(t)
  const a = request(store, { action: 'add', title: 'A' })
  const b = request(store, { action: 'add', title: 'B', dependsOn: [a.id] })
  expectRejection(store, { action: 'delete', id: a.id }, 'REFERENCED')
  assert.deepEqual(request(store, { action: 'export' }).issues, [a, b])
  for (const id of [b.id, a.id]) assert.deepEqual(request(store, { action: 'delete', id }), { deleted: id })
  assert.deepEqual(request(store, { action: 'list' }), [])
  expectRejection(store, { action: 'delete', id: a.id }, 'NOT_FOUND')
})

test('deep dependency chains can be read and checked for cycles without recursion limits', t => {
  const store = freshStore(t)
  const count = 15000
  const id = n => 'I' + String(n).padStart(4, '0')
  // Seed the on-disk state directly because a snapshot this large exceeds CLI argument limits.
  const issues = Array.from({ length: count }, (_, i) => ({
    id: id(i + 1), title: 'Task ' + (i + 1), status: 'open', priority: 'normal',
    dependsOn: i + 1 === count ? [] : [id(i + 2)]
  }))
  mkdirSync(dirname(store), { recursive: true })
  writeFileSync(store, JSON.stringify({ version: 1, nextId: count + 1, issues }))
  assert.deepEqual(request(store, { action: 'list', query: 'Task 14999' }), [{ ...issues[count - 2], blocked: true }])
  expectRejection(store, { action: 'update', id: id(count), changes: { dependsOn: [id(1)] } }, 'DEPENDENCY_CYCLE')
})
