import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fixture, request } from './helpers.mjs'

test('CRUD persists core fields and never recycles IDs, even after the last delete', t => {
  const store = join(fixture(t), 'new directory', 'subdirectory', 'issues.json')
  assert.deepEqual(request(store, { action: 'list' }), [])
  assert.equal(existsSync(store), false)
  const first = { id: 'I0001', title: 'First issue', status: 'open', priority: 'normal', dependsOn: [] }
  assert.deepEqual(request(store, { action: 'add', title: '  First issue  ', extension: 1 }), first)
  assert.deepEqual(JSON.parse(readFileSync(store)), { version: 1, nextId: 2, issues: [first] })

  const renamed = { ...first, title: 'Renamed' }
  assert.deepEqual(request(store, { action: 'update', id: first.id, changes: { title: '  Renamed  ' } }), renamed)
  const changes = { status: 'in_progress', priority: 'high', dependsOn: [] }
  const updated = { ...renamed, ...changes }
  assert.deepEqual(request(store, { action: 'update', id: first.id, changes }), updated)
  assert.deepEqual(request(store, { action: 'list' }), [{ ...updated, blocked: false }])
  assert.equal(request(store, { action: 'add', title: 'Second' }).id, 'I0002')
  assert.deepEqual(request(store, { action: 'delete', id: 'I0002' }), { deleted: 'I0002' })
  assert.equal(request(store, { action: 'add', title: 'Third' }).id, 'I0003')
  for (const id of [first.id, 'I0003']) {
    assert.deepEqual(request(store, { action: 'delete', id }), { deleted: id })
  }
  assert.deepEqual(request(store, { action: 'list' }), [])
  assert.equal(request(store, { action: 'add', title: 'Fourth' }).id, 'I0004')
})

test('malformed requests and invalid targets preserve the saved issue and counter', t => {
  const store = join(fixture(t), 'store.json')
  const issue = request(store, { action: 'add', title: 'Keep' })
  const saved = readFileSync(store)
  for (const payload of ['{', null, [], 42, {}, { action: '__proto__' }, { action: 'unknown' }]) {
    request(store, payload, 'INVALID_INPUT')
    assert.deepEqual(readFileSync(store), saved)
  }
  for (const changes of [undefined, null, [], 'done']) {
    request(store, { action: 'update', id: issue.id, changes }, 'INVALID_INPUT')
  }
  for (const action of ['delete', 'update']) {
    const changes = { title: 'Valid' }
    for (const id of [undefined, null, 1, 'I1', 'I0000']) {
      request(store, { action, id, changes }, 'INVALID_INPUT')
    }
    request(store, { action, id: 'I0123', changes }, 'NOT_FOUND')
  }
  assert.deepEqual(readFileSync(store), saved)
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I0002')
})

test('add and update trim titles and enforce the 1 to 120 character bounds', t => {
  const store = join(fixture(t), 'store.json')
  for (const title of ['x', '🐈'.repeat(120)]) {
    const { id, title: added } = request(store, { action: 'add', title: '  ' + title + '\n' })
    assert.equal(added, title)
    assert.equal(request(store, { action: 'update', id, changes: { title: '\t' + title + ' ' } }).title, title)
    assert.equal(request(store, { action: 'list' }).find(issue => issue.id === id).title, title)
  }
  const saved = readFileSync(store)
  request(store, { action: 'add' }, 'INVALID_INPUT')
  for (const title of [null, 3, '  \t', '', 'x'.repeat(121)]) {
    request(store, { action: 'add', title }, 'INVALID_INPUT')
    request(store, { action: 'update', id: 'I0001', changes: { title } }, 'INVALID_INPUT')
    assert.deepEqual(readFileSync(store), saved)
  }
})

test('valid statuses and priorities persist, invalid known fields roll back the entire edit', t => {
  const store = join(fixture(t), 'store.json')
  const { id } = request(store, { action: 'add', title: 'Keep' })
  for (const [status, priority] of [['in_progress', 'low'], ['done', 'high'], ['open', 'normal']]) {
    const changes = { status, priority }
    const updated = request(store, { action: 'update', id, changes })
    assert.deepEqual(request(store, { action: 'list' }), [{ id, title: 'Keep', ...changes, dependsOn: [], blocked: false }])
    assert.equal(updated.status, status)
    assert.equal(updated.priority, priority)
  }
  const saved = readFileSync(store)
  const invalidFields = {
    priority: ['urgent', 1, null],
    status: ['closed', true, null],
    dependsOn: ['I0001', null, [1], ['I1'], [id, id]],
  }
  for (const [field, values] of Object.entries(invalidFields)) {
    for (const value of values) {
      const fields = { title: 'Should roll back', [field]: value, extension: 12 }
      request(store, { action: 'add', ...fields }, 'INVALID_INPUT')
      request(store, { action: 'update', id, changes: fields }, 'INVALID_INPUT')
      assert.deepEqual(readFileSync(store), saved)
    }
  }
  assert.equal(request(store, { action: 'add', title: 'New' }).id, 'I0002')
})

test('list combines optional priority, status and case-insensitive title filters', t => {
  const store = join(fixture(t), 'store.json')
  const issues = [
    ['Build PARser', 'open', 'high'],
    ['Run parser', 'done', 'high'],
    ['Test parser', 'open', 'normal'],
    ['Check docs', 'open', 'high'],
  ].map(([title, status, priority]) => {
    const issue = request(store, { action: 'add', title, status, priority })
    assert.deepEqual(issue, { id: issue.id, title, status, priority, dependsOn: [] })
    return { ...issue, blocked: false }
  })
  for (const [filters, indices] of [
    [{}, [0, 1, 2, 3]],
    [{ status: 'open' }, [0, 2, 3]],
    [{ priority: 'high' }, [0, 1, 3]],
    [{ query: 'aRs' }, [0, 1, 2]],
    [{ query: '' }, [0, 1, 2, 3]],
    [{ status: 'open', priority: 'high', query: 'ArS' }, [0]],
    [{ query: 'no match' }, []],
  ]) {
    assert.deepEqual(request(store, { action: 'list', ...filters }), indices.map(i => issues[i]))
  }
  for (const filters of [{ status: 'new' }, { priority: 'none' }, { query: 1 }, { query: null }]) {
    request(store, { action: 'list', ...filters }, 'INVALID_INPUT')
  }
})

test('list orders IDs numerically across padding widths and the counter keeps growing', t => {
  const store = join(fixture(t), 'store.json')
  const fields = { title: 'Issue', status: 'open', priority: 'low', dependsOn: [] }
  const issues = ['I10000', 'I0002', 'I9999'].map(id => ({ id, ...fields }))
  writeFileSync(store, JSON.stringify({ version: 1, nextId: 10001, issues }))
  assert.deepEqual(request(store, { action: 'list' }).map(issue => issue.id), ['I0002', 'I9999', 'I10000'])
  assert.equal(request(store, { action: 'add', title: 'Next' }).id, 'I10001')
})

test('case-insensitive title search matches Greek sigma forms and treats punctuation literally', t => {
  const store = join(fixture(t), 'store.json')
  const issue = request(store, { action: 'add', title: 'ΟΣ [v1.0]' })
  for (const query of ['σ [V1.', 'Σ [V1.', 'ς [v1.']) {
    assert.deepEqual(request(store, { action: 'list', query }), [{ ...issue, blocked: false }])
  }
  assert.deepEqual(request(store, { action: 'list', query: 'v1.+' }), [])
  assert.deepEqual(request(store, { action: 'list', query: '.'.repeat(70000) }), [])
  const german = request(store, { action: 'add', title: 'Hauptstraße' })
  assert.deepEqual(request(store, { action: 'list', query: 'STRASSE' }), [{ ...german, blocked: false }])
  request(store, { action: 'add', title: 'ı' })
  assert.deepEqual(request(store, { action: 'list', query: 'i' }), [])
})
