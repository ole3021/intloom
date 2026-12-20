import assert from 'node:assert/strict'
import test from 'node:test'
import { execute } from '../src/engine.mjs'

test('filter, stable sort on an unprojected column, project and limit', () => {
  const rows = Object.freeze([
    { id: 'low', score: 3, active: true, note: 'x' },
    { id: 'tie A', score: 8, active: true },
    { id: 'skip', score: 10, active: false },
    { id: 'tie B', score: 8, active: true, note: 'y' }
  ].map(Object.freeze))
  const query = 'SELECT id, note FROM data WHERE active = true AND score >= 3 ORDER BY score DESC LIMIT 2'
  assert.deepEqual(execute(query, rows), [{ id: 'tie A', note: null }, { id: 'tie B', note: 'y' }])
  const copies = execute('SELECT * FROM data', rows)
  assert.deepEqual(copies, rows)
  assert.notEqual(copies, rows)
  copies.forEach((row, i) => assert.notEqual(row, rows[i]))
})

test('null and missing values sort last, preserving equal-key order in both directions', () => {
  const rows = [{ id: 1 }, { id: 2, k: 'a' }, { id: 3, k: null }, { id: 4, k: 'A' }, { id: 5, k: 'a' }]
  for (const [order, expected] of [['', [4, 2, 5, 1, 3]], [' DESC', [2, 5, 4, 1, 3]]]) {
    const result = execute(`SELECT id FROM data ORDER BY k${order}`, rows)
    assert.deepEqual(result.map(row => row.id), expected)
  }
})

test('predicates compare without coercion and normalize missing fields to null', () => {
  const rows = [{}, { v: null }, { v: 2 }, { v: '2' }, { v: false }, { v: true }].map(
    (row, id) => ({ id, ...row })
  )
  for (const [predicate, ids] of [
    ['v = null', [0, 1]], ['v != null', [2, 3, 4, 5]], ['v = 2', [2]], ["v = '2'", [3]],
    ['v != false', [0, 1, 2, 3, 5]], ['v > 1', [2]], ["v <= '2'", [3]],
    ["v < '3'", [3]], ['v >= false', []], ['v <= null', []]
  ]) {
    const actual = execute(`SELECT id FROM data WHERE ${predicate}`, rows)
    assert.deepEqual(actual.map(row => row.id), ids, predicate)
  }
})

test('only own columns exist, including fields named after Object prototype properties', () => {
  const rows = [JSON.parse('{"__proto__":7,"constructor":"a"}'), Object.create(null)]
  const result = execute('SELECT __proto__, constructor FROM data', rows)
  assert.deepEqual(result, [rows[0], JSON.parse('{"__proto__":null,"constructor":null}')])
  assert.deepEqual(execute('SELECT * FROM data', rows), [rows[0], {}])
  assert.throws(() => execute('SELECT toString FROM data', rows), { code: 'UNKNOWN_COLUMN' })
})

test('all references use the full input schema, even with no output', () => {
  const rows = [{ id: 1 }, { id: 2, score: 4 }]
  assert.deepEqual(execute('SELECT score FROM data WHERE id = 1 ORDER BY score', rows), [{ score: null }])
  for (const query of [
    'SELECT Score FROM data LIMIT 0',
    'SELECT id FROM data WHERE missing = null',
    'SELECT id FROM data WHERE id = 0 ORDER BY missing',
    'SELECT SUM(missing) FROM data WHERE id = 0'
  ]) assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' }, query)
})

test('sort checks every filtered value before LIMIT, including singleton results', () => {
  const query = 'SELECT * FROM data ORDER BY v LIMIT 0'
  for (const rows of [[{ v: false }], [{ v: {} }], [{ v: [] }], [{ v: 1 }, {}, { v: '2' }]]) {
    assert.throws(() => execute(query, rows), { code: 'QUERY_TYPE_ERROR' })
  }
  const rows = [{ v: 'a', id: 1 }, { v: false, id: 2 }]
  assert.deepEqual(execute('SELECT v FROM data WHERE id = 1 ORDER BY v', rows), [{ v: 'a' }])
})

test('aggregates use the filtered set, skip nulls in sums and apply limit last', () => {
  const rows = [{ v: 4.5 }, {}, { v: null }, { v: -2 }, { v: 'skip', hidden: true }]
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE hidden = null', rows), [{ sum: 2.5 }])
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE hidden = null LIMIT 1', rows), [{ count: 4 }])
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE v = null', rows), [{ sum: 0 }])
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), [])
  assert.throws(() => execute('SELECT SUM(v) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' })
})

test('empty inputs yield empty projections and a single aggregate unless limited to zero', () => {
  for (const [query, expected] of [
    ['SELECT missing FROM data WHERE absent = 1 ORDER BY unknown', []],
    ['SELECT COUNT(*) FROM data', [{ count: 0 }]],
    ['SELECT SUM(missing) FROM data', [{ sum: 0 }]],
    ['SELECT SUM(missing) FROM data LIMIT 0', []]
  ]) assert.deepEqual(execute(query, []), expected)
})

test('invalid datasets raise coded errors even if LIMIT would discard all rows', () => {
  const cyclic = {}
  cyclic.self = cyclic
  for (const rows of [
    null, {}, [null], [1], [[]], [new Date()], Array(1),
    [{ v: undefined }], [{ v: Infinity }], [{ v: 1n }], [cyclic]
  ]) assert.throws(() => execute('SELECT * FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' })
})

test('array validation rejects accessors and non-JSON fields before evaluation', () => {
  const accessor = Object.defineProperty([], '0', {
    get() { assert.fail('evaluated an accessor in the input') }
  })
  const customArray = Object.assign([1], { toJSON() { return 2 } })
  for (const rows of [accessor, [{ v: accessor }], [{ v: customArray }]]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' })
  }
  const row = { v: [1, null, 'text'] }
  assert.deepEqual(execute('SELECT v FROM data', [row]), [row])
})
