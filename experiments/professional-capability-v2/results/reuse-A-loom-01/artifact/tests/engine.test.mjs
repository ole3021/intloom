import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from '../src/engine.mjs';

test('filters, stably sorts on an unprojected field, and returns new records', () => {
  const rows = Object.freeze([
    { sku: 'A', stock: 1, active: true },
    { sku: 'B', stock: 5, active: true },
    { sku: 'C', stock: 5, active: true, note: '' },
    { sku: 'D', stock: 9, active: false },
  ].map(Object.freeze));
  assert.deepEqual(execute(
    'SELECT sku, note FROM data WHERE active = true AND stock >= 1 ORDER BY stock DESC LIMIT 2',
    rows,
  ), [{ sku: 'B', note: null }, { sku: 'C', note: '' }]);
  const copies = execute('SELECT * FROM data', rows);
  assert.deepEqual(copies, rows);
  assert.notEqual(copies, rows);
  copies.forEach((row, index) => assert.notEqual(row, rows[index]));
});

test('predicates use strict equality, null for absence, and same-type ordering', () => {
  const rows = [null, '2', 2, true, '10'].map(v => ({ v })).concat({});
  const cases = [
    ['v = 2', [{ v: 2 }]],
    ['v != 2', [{ v: null }, { v: '2' }, { v: true }, { v: '10' }, {}]],
    ['v = null', [{ v: null }, {}]],
    ['v >= 2', [{ v: 2 }]],
    ['v <= true', []],
    ["v < '2'", [{ v: '10' }]],
    ["v > '10'", [{ v: '2' }]],
    ['v >= null', []],
  ];
  for (const [condition, expected] of cases) {
    assert.deepEqual(execute(`SELECT * FROM data WHERE ${condition}`, rows), expected, condition);
  }
});

test('sorts null and absent fields last in either direction and retains tie order', () => {
  const rows = [{ id: 1 }, { id: 2, v: 3 }, { id: 3, v: null }, { id: 4, v: 11 }, { id: 5, v: 3 }];
  for (const [direction, expected] of [['ASC', [2, 5, 4, 1, 3]], ['DESC', [4, 2, 5, 1, 3]]]) {
    const result = execute(`SELECT id FROM data ORDER BY v ${direction}`, rows);
    assert.deepEqual(result.map(row => row.id), expected);
  }
});

test('validates every surviving sort value, including singleton or limited results', () => {
  for (const values of [[false], [{}], [1, null, '1']]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY v LIMIT 0', values.map(v => ({ v }))),
      { code: 'QUERY_TYPE_ERROR' });
  }
  const rows = [{ v: false, keep: false }, { v: 1, keep: true }];
  assert.deepEqual(execute('SELECT v FROM data WHERE keep = true ORDER BY v', rows), [{ v: 1 }]);
});

test('resolves all column references against the whole input before filtering', () => {
  const rows = [{ known: 1 }, { known: 2, extra: 3 }];
  assert.deepEqual(execute('SELECT extra FROM data WHERE known = 1', rows), [{ extra: null }]);
  for (const sql of [
    'SELECT absent FROM data WHERE known = 0',
    'SELECT * FROM data WHERE absent = 1',
    'SELECT known FROM data WHERE known = 0 ORDER BY absent',
    'SELECT SUM(absent) FROM data',
    'SELECT constructor FROM data',
  ]) {
    assert.throws(() => execute(sql, rows), { code: 'UNKNOWN_COLUMN' }, sql);
  }
});

test('treats prototype property names as ordinary own columns', () => {
  const special = JSON.parse('{"__proto__":"aisle 2","constructor":7}');
  const result = execute('SELECT __proto__, constructor FROM data', [{}, special]);
  assert.deepEqual(result, [JSON.parse('{"__proto__":null,"constructor":null}'), special]);
  assert.equal(Object.getPrototypeOf(result[1]), Object.prototype);
});

test('aggregates all filtered rows, then applies LIMIT to the aggregate row', () => {
  const rows = [{ v: 3 }, { v: -1.5 }, {}, { v: null }, { v: 'bad' }];
  assert.deepEqual(execute("SELECT SUM(v) FROM data WHERE v != 'bad' LIMIT 1", rows), [{ sum: 1.5 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE v = null', rows), [{ count: 2 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(v) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('empty inputs bypass column resolution and produce empty aggregates', () => {
  assert.deepEqual(execute('SELECT sku FROM data WHERE stock > 0 ORDER BY id', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(stock) FROM data', []), [{ sum: 0 }]);
});

test('rejects malformed rows and propagates parser errors', () => {
  for (const rows of [null, {}, [null], [5], [[]], [new Date()], [{ v: Infinity }], [{ v: undefined }]]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
  assert.throws(() => execute('SELECT * FROM data OR true', []), { code: 'SQL_PARSE_ERROR' });
});

test('rejects non-JSON record properties before resolving or projecting a column', () => {
  const records = [
    Object.defineProperty({}, 'sku', { value: undefined }),
    { [Symbol('sku')]: 'hidden' },
    { get sku() { assert.fail('validation invoked a getter'); } },
  ];
  for (const row of records) {
    assert.throws(() => execute('SELECT sku FROM data', [{ sku: '0001' }, row]),
      { code: 'QUERY_TYPE_ERROR' });
  }
});
