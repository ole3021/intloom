import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { freshStore, request } from './cli-helper.mjs'

test('add persists a trimmed issue with defaults, and delete preserves the counter', t => {
  const store = freshStore(t)
  assert.deepEqual(request(store, { action: 'list' }), [])
  const issue = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] }
  assert.deepEqual(request(store, { action: 'add', title: '  Write parser  ' }), issue)
  assert.deepEqual(request(store, { action: 'list' }), [{ ...issue, blocked: false }])
  assert.deepEqual(request(store, { action: 'delete', id: issue.id }), { deleted: issue.id })
  assert.deepEqual(request(store, { action: 'export' }), { version: 1, nextId: 2, issues: [] })
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0002')
})

test('malformed request JSON produces a protocol error', t => {
  request(freshStore(t), '{"action":', 'INVALID_INPUT')
})

test('completing a dependency unblocks its dependent and a done dependent prevents reopening', t => {
  const store = freshStore(t)
  const a = request(store, { action: 'add', title: 'A' })
  const b = request(store, { action: 'add', title: 'B', dependsOn: [a.id] })
  const changeStatus = (id, status) => ({ action: 'update', id, changes: { status } })
  assert.deepEqual(request(store, { action: 'list', query: 'B' }), [{ ...b, blocked: true }])
  request(store, changeStatus(b.id, 'done'), 'BLOCKED')
  request(store, changeStatus(a.id, 'done'))
  assert.deepEqual(request(store, { action: 'list', query: 'B' }), [{ ...b, blocked: false }])
  request(store, changeStatus(b.id, 'done'))
  const before = readFileSync(store)
  request(store, changeStatus(a.id, 'in_progress'), 'BLOCKED')
  assert.deepEqual(readFileSync(store), before)
})

test('a late invalid issue in an import leaves the prior store intact', t => {
  const store = freshStore(t)
  const original = request(store, { action: 'add', title: 'Keep me' })
  const snapshot = request(store, { action: 'export' })
  const before = readFileSync(store)
  const issues = [
    { ...original, id: 'I0004', title: 'Replacement' },
    { ...original, id: 'I0005', priority: 'urgent' }
  ]
  request(store, { action: 'import', data: { version: 1, nextId: 6, issues } }, 'INVALID_INPUT')
  assert.deepEqual(readFileSync(store), before)
  assert.deepEqual(request(store, { action: 'export' }), snapshot)
})
