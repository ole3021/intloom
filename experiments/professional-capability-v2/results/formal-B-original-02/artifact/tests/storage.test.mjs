import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { fixture, request, root } from './helpers.mjs'

test('the public command accepts dash-prefixed and filesystem-length store names', t => {
  const directory = fixture(t)
  for (const file of ['-issues.json', 'a'.repeat(250) + '.json']) {
    const cli = join(root, 'src', 'cli.mjs')
    const result = spawnSync(process.execPath, [cli, '--store', file, '--request', '{"action":"add","title":"One"}'], {
      cwd: directory, encoding: 'utf8',
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stdout)
    const issue = { id: 'I0001', title: 'One', status: 'open', priority: 'normal', dependsOn: [] }
    assert.deepEqual(JSON.parse(result.stdout), { ok: true, data: issue })
    assert.deepEqual(request(join(directory, file), { action: 'list' }), [{ ...issue, blocked: false }])
  }
})

test('every mutation publishes a new file while open readers retain the complete old JSON', t => {
  const store = join(fixture(t), 'store.json')
  const { id } = request(store, { action: 'add', title: 'Before' })
  for (const mutation of [
    { action: 'add', title: 'Second' },
    { action: 'update', id, changes: { title: 'After', priority: 'high' } },
    { action: 'delete', id },
    { action: 'import', data: { version: 1, nextId: 15, issues: [] } },
  ]) {
    const before = readFileSync(store)
    const fd = openSync(store, 'r')
    try {
      request(store, mutation)
      assert.deepEqual(readFileSync(fd), before)
      const after = readFileSync(store)
      assert.notDeepEqual(after, before)
      assert.equal(JSON.parse(after).version, 1)
    } finally {
      closeSync(fd)
    }
  }
})

test('readers see complete snapshots throughout repeated imports', async t => {
  const store = join(fixture(t), 'store.json')
  const empty = { version: 1, nextId: 1, issues: [] }
  const issues = Array.from({ length: 90 }, (_, i) => ({
    id: 'I' + String(i + 1).padStart(4, '0'), title: 'Issue ' + i, status: 'open', priority: 'low', dependsOn: [],
  }))
  const full = { version: 1, nextId: issues.length + 1, issues }
  request(store, { action: 'import', data: empty })
  const run = promisify(execFile)
  for (const data of [full, empty, full, empty]) {
    let writing = true
    const writer = run(process.execPath, ['src/cli.mjs', '--store', store, '--request', JSON.stringify({ action: 'import', data })],
      { cwd: root, timeout: 5000 }).finally(() => { writing = false })
    const reader = async () => {
      do {
        const observed = JSON.parse(await readFile(store, 'utf8'))
        assert.deepEqual(observed, observed.nextId === 1 ? empty : full)
      } while (writing)
    }
    const [{ stdout }] = await Promise.all([writer, reader()])
    assert.deepEqual(JSON.parse(stdout), { ok: true, data: { imported: data.issues.length } })
    assert.deepEqual(JSON.parse(readFileSync(store)), data)
  }
})

test('overlapping writers allocate distinct IDs and preserve every acknowledged issue', async t => {
  const store = join(fixture(t), 'new', 'store.json')
  const run = promisify(execFile)
  const titles = Array.from({ length: 16 }, (_, index) => 'Concurrent ' + index)
  const replies = await Promise.all(titles.map(title => run(
    process.execPath,
    ['src/cli.mjs', '--store', store, '--request', JSON.stringify({ action: 'add', title })],
    { cwd: root, timeout: 8000 },
  )))
  const issues = replies.map(({ stdout }, index) => {
    const reply = JSON.parse(stdout)
    assert.equal(reply.ok, true)
    assert.equal(reply.data.title, titles[index])
    return reply.data
  }).sort((a, b) => a.id.localeCompare(b.id))
  assert.deepEqual(issues.map(issue => issue.id), titles.map((_, i) => 'I' + String(i + 1).padStart(4, '0')))
  assert.deepEqual(request(store, { action: 'list' }), issues.map(issue => ({ ...issue, blocked: false })))
  assert.equal(JSON.parse(readFileSync(store)).nextId, titles.length + 1)
})

test('reads and mutations preserve malformed JSON, invalid UTF-8 and damaged store structure', t => {
  const store = join(fixture(t), 'store.json')
  const issue = { id: 'I0001', title: 'Keep', status: 'open', priority: 'normal', dependsOn: [] }
  const snapshot = { version: 1, nextId: 2, issues: [issue] }
  for (const damaged of [
    '{"issues":[',
    Buffer.concat([Buffer.from('{"bad":"'), Buffer.from([255]), Buffer.from('"}')]),
    'null',
    '{"version":1.0000000000000001,"nextId":2,"issues":[]}',
    '{"version":1,"nextId":3.0000000000000001,"issues":[]}',
    JSON.stringify({ ...snapshot, nextId: 1 }),
    JSON.stringify({ ...snapshot, issues: [issue, issue] }),
    JSON.stringify({ ...snapshot, issues: [{ ...issue, priority: null }] }),
    JSON.stringify({ ...snapshot, issues: [{ ...issue, dependsOn: ['I0002'] }] }),
    JSON.stringify({ ...snapshot, issues: [{ ...issue, dependsOn: [issue.id] }] }),
    JSON.stringify({ ...snapshot, nextId: 3, issues: [issue, { ...issue, id: 'I0002', status: 'done', dependsOn: [issue.id] }] }),
  ]) {
    writeFileSync(store, damaged)
    for (const payload of [
      { action: 'list' }, { action: 'export' }, { action: 'add', title: 'New' },
      { action: 'delete', id: issue.id }, { action: 'import', data: snapshot },
    ]) {
      request(store, payload, 'CORRUPT_STORE')
      assert.deepEqual(readFileSync(store), Buffer.from(damaged))
    }
  }
})
