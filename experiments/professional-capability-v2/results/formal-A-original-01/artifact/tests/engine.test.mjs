import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { execute } from '../src/engine.mjs';

test('filter, order and limit by fields outside the projection', () => {
  const rows = Object.freeze([
    { title: 'third', active: true, score: -1.5 },
    { title: 'excluded', active: false, score: 99 },
    { title: 'first', active: true, score: 5 },
    { active: true, score: 1 },
    { title: 'too low', active: true, score: -2 }
  ].map(Object.freeze));
  const sql = 'SELECT title FROM data WHERE active = true AND score >= -1.5 ORDER BY score DESC LIMIT 2';
  assert.deepEqual(execute(sql, rows), [{ title: 'first' }, { title: null }]);
});

test('sorts stably, including ties between null and missing in both directions', () => {
  const rows = [
    { id: 1, key: null }, { id: 2, key: 'b' }, { id: 3, key: 'a' },
    { id: 4 }, { id: 5, key: 'b' }
  ];
  const before = structuredClone(rows);
  assert.deepEqual(execute('SELECT id FROM data ORDER BY key', rows).map(r => r.id), [3, 2, 5, 1, 4]);
  assert.deepEqual(execute('SELECT id FROM data ORDER BY key DESC', rows).map(r => r.id), [2, 5, 3, 1, 4]);
  assert.deepEqual(rows, before);
});

test('star copies each record and retains only the actual fields', () => {
  const rows = [{ title: 'original' }, { score: 2 }];
  const copies = execute('SELECT * FROM data', rows);
  assert.deepEqual(copies, rows);
  assert.notStrictEqual(copies, rows);
  for (const [i, copy] of copies.entries()) assert.notStrictEqual(copy, rows[i]);
  copies[0].title = 'edited';
  assert.equal(rows[0].title, 'original');
});

test('prototype names are ordinary columns and inherited properties are missing', () => {
  const row = Object.assign(Object.create(null), JSON.parse('{"__proto__":"value","constructor":7}'));
  const rows = [row, {}];
  assert.deepEqual(execute('SELECT __proto__, constructor FROM data', rows), [
    JSON.parse('{"__proto__":"value","constructor":7}'),
    JSON.parse('{"__proto__":null,"constructor":null}')
  ]);
  assert.throws(() => execute('SELECT toString FROM data', rows), { code: 'UNKNOWN_COLUMN' });
});

test('comparisons preserve primitive types and treat absent fields as null', () => {
  const rows = [{ v: 2 }, { v: '2' }, { v: null }, {}, { v: true }, { v: '10' }, { v: 7 }];
  for (const [condition, values] of [
    ['v = 2', [2]], ['v != 2', ['2', null, null, true, '10', 7]],
    ['v = null', [null, null]], ['v = true', [true]], ['v <= true', []],
    ['v > null', []], ["v < '2'", ['10']], ['v >= 7', [7]], ['v > 2', [7]]
  ]) {
    const actual = execute(`SELECT v FROM data WHERE ${condition}`, rows);
    assert.deepEqual(actual.map(row => row.v), values, condition);
  }
});

test('validates references against all input rows before filtering or limiting', () => {
  const rows = [{ id: 1 }, { id: 2, late: 1 }];
  assert.deepEqual(execute('SELECT late FROM data WHERE id = 1', rows), [{ late: null }]);
  for (const sql of [
    'SELECT ID FROM data LIMIT 0',
    'SELECT * FROM data WHERE id = 0 AND missing = null',
    'SELECT * FROM data WHERE id = 0 ORDER BY missing',
    'SELECT SUM(missing) FROM data WHERE id = 0'
  ]) {
    assert.throws(() => execute(sql, rows), { code: 'UNKNOWN_COLUMN' }, sql);
  }
});

test('empty input permits all column references and yields empty aggregates', () => {
  assert.deepEqual(execute('SELECT a FROM data WHERE b = 1 ORDER BY c', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(amount) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT SUM(amount) FROM data LIMIT 0', []), []);
});

test('sort validates all filtered values before limit, even for a single row', () => {
  const rows = [{ key: 2, use: true }, { key: '10', use: false }, { key: 1, use: true }];
  assert.deepEqual(execute('SELECT key FROM data WHERE use = true ORDER BY key', rows), [{ key: 1 }, { key: 2 }]);
  for (const invalid of [rows, [{ key: false }], [{ key: {} }]]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY key LIMIT 0', invalid), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('aggregates use the filtered population and limit the single result row', () => {
  const rows = [
    { active: true, amount: 2.75 }, { active: true, amount: -1.25 }, { active: true },
    { active: true, amount: null }, { active: false, amount: 'invalid' }
  ];
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE active = true LIMIT 1', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT SUM(amount) FROM data WHERE active = true', rows), [{ sum: 1.5 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.deepEqual(execute('SELECT SUM(amount) FROM data WHERE active = null', rows), [{ sum: 0 }]);
  assert.throws(() => execute('SELECT SUM(amount) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('rejects malformed datasets and non-JSON fields', () => {
  class CustomRecord {}
  for (const rows of [null, {}, [null], [42], [[]], [new Date()], [new CustomRecord()],
    [Object.create({})], [Object.create(Object.create(null))], Array(1),
    [{ v: undefined }], [{ v: Infinity }], [{ v: 1n }]]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('plain JSON records parsed in another realm can be queried and sorted', () => {
  const rows = runInNewContext(`JSON.parse('[{"id":1},{"id":2,"rank":4},{"id":3,"rank":4}]')`);
  assert.deepEqual(execute('SELECT id, rank FROM data ORDER BY rank DESC LIMIT 2', rows), [
    { id: 2, rank: 4 }, { id: 3, rank: 4 }
  ]);
  assert.equal(JSON.stringify(rows), '[{"id":1},{"id":2,"rank":4},{"id":3,"rank":4}]');
});
