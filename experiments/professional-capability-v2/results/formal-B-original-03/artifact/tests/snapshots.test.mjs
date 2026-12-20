import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { expectRejection, freshStore, request } from './cli-helper.mjs'

function issue(id, fields = {}) {
  return { id, title: id, status: 'open', priority: 'normal', dependsOn: [], ...fields }
}

test('export and restore preserve core issues and the allocation after a deletion', t => {
  const source = freshStore(t)
  assert.deepEqual(request(source, { action: 'export' }), { version: 1, nextId: 1, issues: [] })
  assert.equal(existsSync(source), false)
  const first = request(source, { action: 'add', title: 'Keep' })
  const last = request(source, { action: 'add', title: 'Remove' })
  request(source, { action: 'delete', id: last.id })
  const data = request(source, { action: 'export' })
  assert.deepEqual(data, { version: 1, nextId: 3, issues: [issue('I0001', { title: 'Keep' })] })
  assert.deepEqual(data.issues, [first])
  const restored = freshStore(t)
  assert.deepEqual(request(restored, { action: 'import', data }), { imported: 1 })
  assert.deepEqual(request(restored, { action: 'export' }), data)
  assert.equal(request(restored, { action: 'add', title: 'Next' }).id, 'I0003')
})

test('replacement resolves forward references and restores the counter even for an empty snapshot', t => {
  const store = freshStore(t)
  request(store, { action: 'add', title: 'Replaced' })
  const prerequisite = issue('I0003', { status: 'done' })
  const dependent = issue('I0005', { dependsOn: [prerequisite.id] })
  const data = { version: 1, nextId: 12, issues: [{ ...dependent, title: '  I0005  ' }, prerequisite] }
  assert.deepEqual(request(store, { action: 'import', data }), { imported: 2 })
  assert.deepEqual(request(store, { action: 'list' }), [
    { ...prerequisite, blocked: false }, { ...dependent, blocked: false }
  ])
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0012')

  const empty = { version: 1, nextId: 20, issues: [] }
  assert.deepEqual(request(store, { action: 'import', data: empty }), { imported: 0 })
  assert.deepEqual(request(store, { action: 'list' }), [])
  assert.deepEqual(request(store, { action: 'export' }), empty)
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0020')
})

test('list computes blocking from all prerequisites and sorts imported IDs numerically', t => {
  const store = freshStore(t)
  const done = issue('I0001', { status: 'done' })
  const open = issue('I0002')
  const ready = issue('I9999', { dependsOn: [done.id] })
  const waiting = issue('I10000', { priority: 'high', dependsOn: [done.id, open.id] })
  const data = { version: 1, nextId: 10001, issues: [waiting, ready, open, done] }
  request(store, { action: 'import', data })
  assert.deepEqual(request(store, { action: 'list' }), [done, open, ready, waiting].map(row => ({
    ...row, blocked: row.id === waiting.id
  })))
  const filter = { action: 'list', priority: 'high' }
  assert.deepEqual(request(store, filter), [{ ...waiting, blocked: true }])
  request(store, { action: 'update', id: open.id, changes: { status: 'done' } })
  assert.deepEqual(request(store, filter), [{ ...waiting, blocked: false }])
  const exported = request(store, { action: 'export' })
  assert.deepEqual(exported.issues.find(row => row.id === waiting.id), waiting)
  assert.ok(exported.issues.every(row => !Object.hasOwn(row, 'blocked')))
})

test('import validates the snapshot header, IDs and every required issue field before replacing data', t => {
  const store = freshStore(t)
  request(store, { action: 'add', title: 'Keep' })
  const row = issue('I0003')
  const valid = { version: 1, nextId: 4, issues: [row] }
  const invalid = [
    undefined, null, [], {}, { ...valid, version: 2 }, { ...valid, issues: {} },
    { ...valid, issues: [null] }, { ...valid, issues: [row, row] },
    { version: 1, issues: [], nextId: 0 }
  ]
  for (const key of Object.keys(valid)) {
    const partial = { ...valid }
    delete partial[key]
    invalid.push(partial)
  }
  for (const nextId of [2, 3, '4', 4.5, Number.MAX_SAFE_INTEGER + 1]) invalid.push({ ...valid, nextId })
  for (const key of Object.keys(row)) {
    const partial = { ...row }
    delete partial[key]
    invalid.push({ ...valid, issues: [partial] })
  }
  for (const fields of [
    { id: 'I1' }, { id: 'A0001' }, { id: 'I0000' }, { id: 'I00003' },
    { title: null }, { title: '  ' }, { title: 'X'.repeat(121) }, { status: 'closed' }, { priority: false },
    { dependsOn: null }, { dependsOn: [1] }, { dependsOn: ['I1'] }, { dependsOn: ['I0001', 'I0001'] }
  ]) invalid.push({ ...valid, issues: [{ ...row, ...fields }] })
  for (const data of invalid) expectRejection(store, { action: 'import', data })
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0002')
})

test('import checks references, cycles and completion in the replacement graph alone', t => {
  const store = freshStore(t)
  const old = request(store, { action: 'add', title: 'Original' })
  const a = issue('I0007', { status: 'in_progress' })
  const b = issue('I0008', { dependsOn: [a.id] })
  for (const [issues, code] of [
    [[{ ...a, dependsOn: [old.id] }], 'NOT_FOUND'],
    [[{ ...a, dependsOn: [a.id] }], 'DEPENDENCY_CYCLE'],
    [[{ ...a, dependsOn: [b.id] }, b], 'DEPENDENCY_CYCLE'],
    [[{ ...b, status: 'done' }, a], 'BLOCKED']
  ]) {
    expectRejection(store, { action: 'import', data: { version: 1, nextId: 17, issues } }, code)
  }
  assert.deepEqual(request(store, { action: 'export' }), { version: 1, nextId: 2, issues: [old] })
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0002')
})
