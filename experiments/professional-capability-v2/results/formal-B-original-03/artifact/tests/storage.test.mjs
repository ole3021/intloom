import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import {
  closeSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync
} from 'node:fs'
import { dirname } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { expectRejection, freshStore, request } from './cli-helper.mjs'

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
const runProcess = promisify(execFile)

function requestWithPreload(store, input, preload) {
  const result = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(preload),
    cli, '--store', store, '--request', JSON.stringify(input)
  ], { encoding: 'utf8', timeout: 10000 })
  if (result.error) throw result.error
  return result
}

test('each mutation replaces an existing file while its open descriptor retains the old bytes', t => {
  const store = freshStore(t)
  const first = request(store, { action: 'add', title: 'Initial' })
  const second = { ...first, id: 'I0002', title: 'Another' }
  const updated = { ...first, priority: 'high' }
  const replacement = { version: 1, nextId: 40, issues: [{ ...first, title: 'Imported' }] }
  for (const [input, expected] of [
    [{ action: 'add', title: second.title }, { version: 1, nextId: 3, issues: [first, second] }],
    [{ action: 'update', id: first.id, changes: { priority: 'high' } }, { version: 1, nextId: 3, issues: [updated, second] }],
    [{ action: 'delete', id: first.id }, { version: 1, nextId: 3, issues: [second] }],
    [{ action: 'import', data: replacement }, replacement]
  ]) {
    const before = readFileSync(store)
    const oldDescriptor = openSync(store, 'r')
    try {
      request(store, input)
      assert.deepEqual(JSON.parse(readFileSync(store)), expected)
      assert.deepEqual(readFileSync(oldDescriptor), before)
      assert.notDeepEqual(readFileSync(store), before)
    } finally {
      closeSync(oldDescriptor)
    }
  }
})

test('a failed rename preserves the previous store, removes its temporary file and releases the writer lock', t => {
  const store = freshStore(t)
  const first = request(store, { action: 'add', title: 'Keep me' })
  const before = readFileSync(store)
  const directory = dirname(store)
  const entries = readdirSync(directory).sort()
  // Intercept just the last rename in the child to inspect the actual staged file
  // on disk and simulate a filesystem error at the commit boundary.
  const staged = { ...first, id: 'I0002', title: 'Staged', dependsOn: [first.id] }
  const replacement = { version: 1, nextId: 50, issues: [staged, first] }
  const add = { action: 'add', title: staged.title, dependsOn: staged.dependsOn }
  const update = { action: 'update', id: first.id, changes: { priority: 'low' } }
  for (const [input, expected] of [
    [add, { version: 1, nextId: 3, issues: [first, staged] }],
    [update, { version: 1, nextId: 2, issues: [{ ...first, priority: 'low' }] }],
    [{ action: 'delete', id: first.id }, { version: 1, nextId: 2, issues: [] }],
    [{ action: 'import', data: replacement }, replacement]
  ]) {
    const result = requestWithPreload(store, input, `
      import assert from 'node:assert/strict'
      import fs from 'node:fs'
      import { syncBuiltinESMExports } from 'node:module'
      import { dirname } from 'node:path'
      fs.renameSync = (source, target) => {
        assert.equal(target, ${JSON.stringify(store)})
        assert.notEqual(source, target)
        assert.equal(dirname(source), dirname(target))
        assert.deepEqual(JSON.parse(fs.readFileSync(source)), ${JSON.stringify(expected)})
        throw Error('Test failure before rename.')
      }
      syncBuiltinESMExports()
    `)
    assert.equal(result.status, 1)
    assert.deepEqual(JSON.parse(result.stdout), {
      ok: false, error: { code: 'STORE_ERROR', message: 'Test failure before rename.' }
    })
    assert.deepEqual(readFileSync(store), before)
    assert.deepEqual(readdirSync(directory).sort(), entries)
  }
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0002')
})

test('a fresh writer can continue after the preceding process dies just after rename', { skip: process.platform === 'win32' }, t => {
  const store = freshStore(t)
  request(store, { action: 'add', title: 'Original' })
  const result = requestWithPreload(store, { action: 'add', title: 'Replaced' }, `
    import fs from 'node:fs'
    import { syncBuiltinESMExports } from 'node:module'
    const rename = fs.renameSync
    fs.renameSync = (source, target) => {
      rename(source, target)
      process.kill(process.pid, 'SIGKILL')
    }
    syncBuiltinESMExports()
  `)
  assert.equal(result.signal, 'SIGKILL')
  assert.deepEqual(request(store, { action: 'list' }).map(issue => issue.title), ['Original', 'Replaced'])
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0003')
})

test('malformed or structurally invalid store data survives all six operations', t => {
  const store = freshStore(t)
  mkdirSync(dirname(store), { recursive: true })
  const invalidEncoding = Buffer.from('{"version":1,"nextId":2,"issues":[{"id":"I0001","title":"X","status":"open","priority":"normal","dependsOn":[]}]}')
  invalidEncoding[invalidEncoding.indexOf('X')] = 0xff
  for (const invalid of ['{"version":', 'null', '{"version":1,"issues":[],"nextId":0}', invalidEncoding]) {
    const before = Buffer.from(invalid)
    writeFileSync(store, before)
    for (const input of [
      { action: 'list' }, { action: 'add', title: 'New' },
      { action: 'update', id: 'I0001', changes: {} }, { action: 'delete', id: 'I0001' },
      { action: 'export' }, { action: 'import', data: { version: 1, nextId: 1, issues: [] } }
    ]) {
      request(store, input, 'CORRUPT_STORE')
      assert.deepEqual(readFileSync(store), before)
    }
  }
})

test('graph errors in stored JSON report corruption and prevent replacement', t => {
  const store = freshStore(t)
  const a = request(store, { action: 'add', title: 'A' })
  const b = { ...a, id: 'I0002', dependsOn: [a.id] }
  const clean = { version: 1, nextId: 3, issues: [a, b] }
  for (const issues of [[b], [{ ...a, dependsOn: [b.id] }, b], [a, { ...b, status: 'done' }]]) {
    writeFileSync(store, JSON.stringify({ ...clean, issues }))
    expectRejection(store, { action: 'export' }, 'CORRUPT_STORE')
    expectRejection(store, { action: 'import', data: clean }, 'CORRUPT_STORE')
  }
})

test('failed mutations preserve stored bytes, the export and the next allocation', t => {
  const store = freshStore(t)
  const a = request(store, { action: 'add', title: 'A' })
  const b = request(store, { action: 'add', title: 'B', dependsOn: [a.id] })
  const original = request(store, { action: 'export' })
  const invalid = { version: 1, nextId: 100, issues: [a, { ...b, title: '' }] }
  for (const [input, code] of [
    [{ action: 'add', title: 'C', dependsOn: ['I0999'] }, 'NOT_FOUND'],
    [{ action: 'update', id: b.id, changes: { status: 'done' } }, 'BLOCKED'],
    [{ action: 'delete', id: a.id }, 'REFERENCED'],
    [{ action: 'import', data: invalid }, 'INVALID_INPUT']
  ]) {
    expectRejection(store, input, code)
    assert.deepEqual(request(store, { action: 'export' }), original)
  }
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0003')
})

test('list sorts IDs numerically across the four-digit boundary', t => {
  const store = freshStore(t)
  const issue = request(store, { action: 'add', title: 'Fixture' })
  const ids = ['I10000', 'I0011', 'I9999', 'I0002']
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10001, issues: ids.map(id => ({ ...issue, id })) }))
  assert.deepEqual(request(store, { action: 'list' }).map(row => row.id), ['I0002', 'I0011', 'I9999', 'I10000'])
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I10001')
})

test('overlapping add processes allocate distinct IDs and persist every issue', async t => {
  const store = freshStore(t)
  const add = async title => {
    const input = JSON.stringify({ action: 'add', title })
    const { stdout } = await runProcess(process.execPath, [cli, '--store', store, '--request', input], { timeout: 15000 })
    const reply = JSON.parse(stdout)
    assert.equal(reply.ok, true)
    assert.equal(reply.data.title, title)
    return reply.data
  }
  const count = 12
  const results = await Promise.allSettled(Array.from({ length: count }, (_, i) => add('Issue ' + i)))
  const issues = results.map(result => {
    if (result.status === 'rejected') throw result.reason
    return result.value
  })
  const rows = request(store, { action: 'list' })
  assert.equal(rows.length, count)
  assert.deepEqual(rows.map(row => row.id), Array.from({ length: count }, (_, i) => 'I' + String(i + 1).padStart(4, '0')))
  assert.deepEqual(rows, issues.sort((a, b) => a.id.localeCompare(b.id)).map(issue => ({ ...issue, blocked: false })))
  assert.equal(JSON.parse(readFileSync(store)).nextId, count + 1)
})
