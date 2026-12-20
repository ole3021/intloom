import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fixture, request, root } from './helpers.mjs'

const base = { id: 'I0003', title: 'Build', status: 'done', priority: 'normal', dependsOn: [] }
const child = { id: 'I0008', title: 'Test', status: 'open', priority: 'high', dependsOn: [base.id] }
const snapshot = { version: 1, nextId: 20, issues: [child, base] }

test('snapshots replace the store, resolve forward references, and preserve allocation gaps', t => {
  const directory = fixture(t)
  const store = join(directory, 'nested', 'store.json')
  const destination = join(directory, 'restored.json')
  assert.deepEqual(request(store, { action: 'export' }), { version: 1, nextId: 1, issues: [] })
  assert.equal(existsSync(store), false)
  request(store, { action: 'add', title: 'Obsolete' })
  assert.deepEqual(request(store, { action: 'import', data: snapshot }), { imported: 2 })
  assert.deepEqual(request(store, { action: 'list' }), [base, child].map(issue => ({ ...issue, blocked: false })))
  assert.equal(request(store, { action: 'add', title: 'Transient' }).id, 'I0020')
  request(store, { action: 'delete', id: 'I0020' })
  const data = request(store, { action: 'export' })
  assert.deepEqual(data, { ...snapshot, nextId: 21 })
  assert.deepEqual(request(destination, { action: 'import', data }), { imported: 2 })
  assert.equal(request(destination, { action: 'add', title: 'After restore' }).id, 'I0021')
  assert.deepEqual(request(destination, { action: 'import', data: { version: 1, nextId: 5, issues: [] } }), { imported: 0 })
  assert.deepEqual(request(destination, { action: 'list' }), [])
  assert.equal(request(destination, { action: 'add', title: 'Fresh' }).id, 'I0005')
})

test('import rejects malformed snapshots, noncanonical IDs, missing fields, and invalid counters', t => {
  const store = join(fixture(t), 'store.json')
  request(store, { action: 'add', title: 'Keep me' })
  const saved = readFileSync(store)
  const withLast = last => ({ ...snapshot, issues: [base, last] })
  const cases = [
    undefined, null, [], 1, {}, { version: 1, issues: [] }, { nextId: 1, issues: [] },
    { version: 1, nextId: 1 }, { ...snapshot, issues: {} },
    ...[2, '1'].map(version => ({ ...snapshot, version })),
    ...[0, -1, 2, 3, 3.5, '4'].map(nextId => ({ version: 1, nextId, issues: [base] })),
    { version: 1, nextId: 0, issues: [] },
    withLast(null), withLast([]),
  ]
  for (const field of Object.keys(child)) {
    const last = { ...child }
    delete last[field]
    cases.push(withLast(last))
  }
  for (const [field, invalid] of Object.entries({
    id: [base.id, 2, 'K0002', 'I', 'I2', 'I00002', 'I0000'],
    title: [false, '', ' ', 'x'.repeat(121)],
    status: ['finished', null],
    priority: ['medium', 1],
    dependsOn: [base.id, [2], ['I3'], [base.id, base.id]],
  })) {
    for (const value of invalid) cases.push(withLast({ ...child, [field]: value }))
  }
  for (const data of cases) {
    request(store, { action: 'import', data }, 'INVALID_INPUT')
    assert.deepEqual(readFileSync(store), saved)
  }
  assert.deepEqual(request(store, { action: 'export' }), JSON.parse(saved))
})

test('import validates the incoming graph in isolation before replacing any saved data', t => {
  const store = join(fixture(t), 'store.json')
  const old = request(store, { action: 'add', title: 'Old' })
  const saved = readFileSync(store)
  for (const [issues, code] of [
    [[{ ...child, dependsOn: [old.id] }], 'NOT_FOUND'],
    [[{ ...child, dependsOn: [child.id] }], 'DEPENDENCY_CYCLE'],
    [[child, { ...base, status: 'open', dependsOn: [child.id] }], 'DEPENDENCY_CYCLE'],
    ...['open', 'in_progress'].map(status => [[{ ...child, status: 'done' }, { ...base, status }], 'BLOCKED']),
  ]) {
    request(store, { action: 'import', data: { ...snapshot, issues } }, code)
    assert.deepEqual(readFileSync(store), saved)
    assert.deepEqual(request(store, { action: 'export' }), { version: 1, nextId: 2, issues: [old] })
  }
})

test('rejected edits preserve the original bytes, core fields and counter', t => {
  const store = join(fixture(t), 'store.json')
  const first = request(store, { action: 'add', title: 'Original', extension: true })
  const second = request(store, { action: 'add', title: 'Second' })
  const renamed = { ...second, title: 'Renamed' }
  assert.deepEqual(request(store, { action: 'update', id: second.id, changes: { title: renamed.title } }), renamed)
  const changes = { status: 'in_progress', priority: 'high', dependsOn: [first.id] }
  assert.deepEqual(request(store, { action: 'update', id: second.id, changes }), { ...renamed, ...changes })
  const data = { version: 1, nextId: 3, issues: [first, { ...renamed, ...changes }] }
  assert.deepEqual(request(store, { action: 'export' }), data)
  assert.deepEqual(Object.keys(first).sort(), ['dependsOn', 'id', 'priority', 'status', 'title'])
  const saved = readFileSync(store)
  for (const [payload, code] of [
    [{ action: 'update', id: first.id, changes: { title: 'Discard', priority: null } }, 'INVALID_INPUT'],
    [{ action: 'add', title: 'Discard', priority: 'urgent', extension: true }, 'INVALID_INPUT'],
    [{ action: 'delete', id: first.id }, 'REFERENCED'],
    [{ action: 'import', data: { ...snapshot, issues: [base, { ...child, status: 'closed' }] } }, 'INVALID_INPUT'],
  ]) {
    request(store, payload, code)
    assert.deepEqual(readFileSync(store), saved)
    assert.deepEqual(request(store, { action: 'export' }), data)
  }
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0003')
})

test('snapshot integer validation uses the original JSON number, including exponent notation', t => {
  const store = join(fixture(t), 'store.json')
  const raw = (version, nextId) =>
    '{"action":"import","data":{"version":' + version + ',"nextId":' + nextId + ',"issues":[]}}'
  assert.deepEqual(request(store, raw('0.10e1', '0.125e3')), { imported: 0 })
  const saved = readFileSync(store)
  assert.equal(JSON.parse(saved).nextId, 125)
  for (const [version, nextId] of [
    ['1', '2.0000000000000001'],
    ['1.0000000000000001', '2'],
    ['1', '9007199254740991.1'],
  ]) {
    request(store, raw(version, nextId), 'INVALID_INPUT')
    assert.deepEqual(readFileSync(store), saved)
  }
})

test('counters round-trip exactly and adjacent large IDs sort in numeric order', t => {
  const directory = fixture(t)
  const store = join(directory, 'store.json')
  const restored = join(directory, 'restored.json')
  const older = { ...base, id: 'I9007199254740992' }
  const newer = { ...child, id: 'I9007199254740993', dependsOn: [older.id] }
  const snapshot = '{"version":1,"nextId":9007199254740995,"issues":' + JSON.stringify([newer, older]) + '}'
  request(store, '{"action":"import","data":' + snapshot + '}')
  assert.deepEqual(request(store, { action: 'list' }), [older, newer].map(issue => ({ ...issue, blocked: false })))
  const reply = spawnSync(process.execPath, ['src/cli.mjs', '--store', store, '--request', '{"action":"export"}'], {
    cwd: root, encoding: 'utf8',
  })
  assert.ifError(reply.error)
  assert.equal(reply.status, 0, reply.stdout)
  const exported = JSON.parse(reply.stdout, (key, value, context) => key === 'nextId' ? JSON.rawJSON(context.source) : value)
  assert.equal(exported.ok, true)
  assert.equal(exported.data.nextId.rawJSON, '9007199254740995')
  request(restored, { action: 'import', data: exported.data })
  const next = request(restored, { action: 'add', title: 'After restore', dependsOn: [newer.id] })
  assert.equal(next.id, 'I9007199254740995')
  request(restored, { action: 'delete', id: next.id })
  assert.equal(request(restored, { action: 'add', title: 'After delete' }).id, 'I9007199254740996')
})
