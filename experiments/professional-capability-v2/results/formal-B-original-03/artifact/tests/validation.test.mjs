import assert from 'node:assert/strict'
import test from 'node:test'
import { expectRejection, freshStore, request } from './cli-helper.mjs'

test('malformed requests, invalid fields and unknown actions preserve the populated store', t => {
  const store = freshStore(t)
  const { id } = request(store, { action: 'add', title: 'Keep', extra: 1 })
  for (const raw of ['{"action":', 'null', '[]', '42', '{}', '{"action":"typo"}', '{"action":false}']) {
    expectRejection(store, raw)
  }
  for (const changes of [null, [], 1, 'done']) expectRejection(store, { action: 'update', id, changes })
  expectRejection(store, { action: 'update', id })
  expectRejection(store, { action: 'update', id, changes: { priority: null, extra: 'ignored' } })
  for (const target of [undefined, '', 1, null, 'I1', 'I0000', 'I00001']) {
    expectRejection(store, { action: 'update', id: target, changes: { title: 'New' } })
    expectRejection(store, { action: 'delete', id: target })
  }
  expectRejection(store, { action: 'delete', id: 'I0300' }, 'NOT_FOUND')
  expectRejection(store, { action: 'update', id: 'I0300', changes: {} }, 'NOT_FOUND')
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0002')
})

test('add and update trim titles, accept both boundaries and reject invalid titles atomically', t => {
  const store = freshStore(t)
  for (const title of ['X', 'a'.repeat(120), '🙂'.repeat(120)]) {
    const padded = '  ' + title + '\t'
    const issue = request(store, { action: 'add', title: padded })
    assert.equal(issue.title, title)
    assert.equal(request(store, { action: 'update', id: 'I0001', changes: { title: padded } }).title, title)
  }
  expectRejection(store, { action: 'add' })
  for (const title of [' \r\n', '', 'a'.repeat(121), 5, null]) {
    expectRejection(store, { action: 'add', title })
    expectRejection(store, { action: 'update', id: 'I0001', changes: { title } })
  }
})

test('status and priority enforce the same enumerations on add, update and list', t => {
  const store = freshStore(t)
  for (const [status, priority] of [['open', 'normal'], ['in_progress', 'high'], ['done', 'low']]) {
    const issue = request(store, { action: 'add', title: 'Independent issue', status, priority })
    const updated = request(store, { action: 'update', id: 'I0001', changes: { status, priority } })
    for (const item of [issue, updated]) {
      assert.equal(item.status, status)
      assert.equal(item.priority, priority)
      assert.ok(request(store, { action: 'list', status, priority }).some(row => row.id === item.id))
    }
  }
  for (const field of ['status', 'priority']) {
    for (const invalid of ['unknown', null, false]) {
      expectRejection(store, { action: 'add', title: 'Invalid', [field]: invalid })
      expectRejection(store, { action: 'update', id: 'I0001', changes: { [field]: invalid } })
      expectRejection(store, { action: 'list', [field]: invalid })
    }
  }
})

test('malformed dependency fields are rejected before a mutation', t => {
  const store = freshStore(t)
  const { id } = request(store, { action: 'add', title: 'Original' })
  for (const dependsOn of [id, null, [false], ['I1'], [id, id]]) {
    expectRejection(store, { action: 'add', title: 'Invalid', dependsOn })
    expectRejection(store, { action: 'update', id, changes: { dependsOn } })
  }
})
