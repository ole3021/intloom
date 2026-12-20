import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { freshStore, request } from './cli-helper.mjs'

test('independent issues survive each CRUD process and retain their other fields', t => {
  const store = freshStore(t)
  assert.deepEqual(request(store, { action: 'list' }), [])
  assert.equal(existsSync(store), false)
  const expected = { id: 'I0001', title: 'Write parser', status: 'open', priority: 'normal', dependsOn: [] }
  assert.deepEqual(request(store, { action: 'add', title: '  Write parser  ' }), expected)
  const updated = { ...expected, priority: 'low' }
  assert.deepEqual(request(store, { action: 'update', id: expected.id, changes: { priority: 'low' } }), updated)
  assert.deepEqual(request(store, { action: 'list' }), [{ ...updated, blocked: false }])
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: 2, issues: [updated] })
  const changes = { title: '  Ship parser ', status: 'done', priority: 'high', dependsOn: [] }
  const finished = { ...expected, ...changes, title: 'Ship parser' }
  assert.deepEqual(request(store, { action: 'update', id: expected.id, changes }), finished)
  assert.deepEqual(request(store, { action: 'list' }), [{ ...finished, blocked: false }])
  assert.deepEqual(request(store, { action: 'delete', id: expected.id }), { deleted: expected.id })
  assert.deepEqual(request(store, { action: 'list' }), [])
  request(store, { action: 'delete', id: expected.id }, 'NOT_FOUND')
  request(store, { action: 'update', id: expected.id, changes: { title: 'Gone' } }, 'NOT_FOUND')
})

test('deleting the highest ID and emptying the store both preserve the high water mark', t => {
  const store = freshStore(t)
  const add = () => request(store, { action: 'add', title: 'Issue' }).id
  const remove = id => request(store, { action: 'delete', id })
  assert.deepEqual([add(), add(), add()], ['I0001', 'I0002', 'I0003'])
  remove('I0003')
  assert.equal(add(), 'I0004')
  for (const id of ['I0001', 'I0002', 'I0004']) remove(id)
  assert.equal(add(), 'I0005')
})

test('list combines optional filters, matches title substrings case-insensitively and preserves ID order', t => {
  const store = freshStore(t)
  for (const [title, status, priority] of [
    ['Write Parser', 'open', 'high'],
    ['Read PARSER', 'open', 'low'],
    ['Fast Parser', 'done', 'high'],
    ['Writer', 'open', 'high']
  ]) request(store, { action: 'add', title, status, priority })
  const titles = filters => request(store, { action: 'list', ...filters }).map(issue => issue.title)
  assert.deepEqual(titles({ status: 'open' }), ['Write Parser', 'Read PARSER', 'Writer'])
  assert.deepEqual(titles({ priority: 'high' }), ['Write Parser', 'Fast Parser', 'Writer'])
  assert.deepEqual(titles({ query: 'aRs' }), ['Write Parser', 'Read PARSER', 'Fast Parser'])
  assert.deepEqual(titles({ status: 'open', priority: 'high', query: 'aRs' }), ['Write Parser'])
  assert.deepEqual(titles({ query: 'absent' }), [])
  for (const filters of [{ status: 'closed' }, { priority: null }, { query: 1 }]) {
    request(store, { action: 'list', ...filters }, 'INVALID_INPUT')
  }
})

test('list matches Unicode case variants and treats query punctuation literally', t => {
  const store = freshStore(t)
  const issue = request(store, { action: 'add', title: 'ΟΣ [İ] .*' })
  for (const query of ['Σ', 'σ', 'ς', '[i\u0307]', '.*']) {
    assert.deepEqual(request(store, { action: 'list', query }), [{ ...issue, blocked: false }])
  }
  for (const query of ['[x]', '.+', '-'.repeat(4096)]) {
    assert.deepEqual(request(store, { action: 'list', query }), [])
  }
})
