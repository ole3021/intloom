import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fixture, request } from './helpers.mjs'

test('a missing nested store supports the issue lifecycle across processes', t => {
  const store = join(fixture(t), 'new directory', 'nested', 'store.json')
  const issue = { id: 'I0001', title: 'First issue', status: 'open', priority: 'normal', dependsOn: [] }
  assert.deepEqual(request(store, { action: 'list' }), [])
  assert.deepEqual(request(store, { action: 'add', title: '  First issue  ' }), issue)
  JSON.parse(readFileSync(store, 'utf8'))

  const changes = { status: 'in_progress', priority: 'high' }
  assert.deepEqual(request(store, { action: 'update', id: issue.id, changes }), { ...issue, ...changes })
  assert.deepEqual(request(store, { action: 'list' }), [{ ...issue, ...changes, blocked: false }])
  assert.deepEqual(request(store, { action: 'delete', id: issue.id }), { deleted: issue.id })
  assert.deepEqual(request(store, { action: 'export' }), { version: 1, nextId: 2, issues: [] })
  assert.equal(request(store, { action: 'add', title: 'Second issue' }).id, 'I0002')
})

test('dependencies control blocked results, completion, deletion, and reopening', t => {
  const store = join(fixture(t), 'store.json')
  const base = request(store, { action: 'add', title: 'Parser' })
  const child = request(store, { action: 'add', title: 'Test parser', priority: 'high', dependsOn: [base.id] })
  const filter = { action: 'list', query: 'ST PaR', status: 'open', priority: 'high' }
  assert.deepEqual(request(store, filter), [{ ...child, blocked: true }])
  request(store, { action: 'delete', id: base.id }, 'REFERENCED')
  const finish = { action: 'update', id: child.id, changes: { status: 'done' } }
  request(store, finish, 'BLOCKED')
  request(store, { ...finish, id: base.id })
  assert.deepEqual(request(store, filter), [{ ...child, blocked: false }])
  request(store, finish)
  request(store, { action: 'update', id: base.id, changes: { status: 'open' } }, 'BLOCKED')
  assert.equal(request(store, { action: 'export' }).issues.find(i => i.id === base.id).status, 'done')
})

test('import replaces the store, preserves its counter, and rolls back invalid input', t => {
  const store = join(fixture(t), 'store.json')
  request(store, { action: 'add', title: 'Old issue' })
  const issue = { id: 'I0008', title: 'Imported', status: 'open', priority: 'low', dependsOn: [] }
  const data = { version: 1, nextId: 15, issues: [issue] }
  assert.deepEqual(request(store, { action: 'import', data }), { imported: 1 })
  assert.deepEqual(request(store, { action: 'export' }), data)
  const saved = readFileSync(store)

  const invalid = { ...issue, id: 'I0009', dependsOn: [issue.id, issue.id] }
  request(store, { action: 'import', data: { ...data, issues: [issue, invalid] } }, 'INVALID_INPUT')
  assert.deepEqual(readFileSync(store), saved)
  request(store, '{"action":', 'INVALID_INPUT')
  assert.deepEqual(readFileSync(store), saved)
  assert.deepEqual(request(store, { action: 'export' }), data)
  assert.equal(request(store, { action: 'add', title: 'After import' }).id, 'I0015')
})

test('a mutation reports corrupt JSON and preserves the original store bytes', t => {
  const store = join(fixture(t), 'store.json')
  const damaged = '{"issues":['
  writeFileSync(store, damaged)
  request(store, { action: 'add', title: 'Keep the original file' }, 'CORRUPT_STORE')
  assert.equal(readFileSync(store, 'utf8'), damaged)
})
