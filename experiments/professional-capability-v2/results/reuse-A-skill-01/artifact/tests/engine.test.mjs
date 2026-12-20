import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from '../src/engine.mjs';

test('filters before sorting, keeps ties stable, and projects missing fields as null', () => {
  const rows = Object.freeze([
    { sku: 'held', stock: 'pending', ready: false },
    { sku: 'A', stock: null, ready: true },
    { sku: 'B', stock: 3, ready: true },
    { sku: 'C', stock: 3, ready: true, note: 'fragile' },
    { sku: 'D', stock: 10, ready: true },
    { sku: 'E', ready: true },
  ].map(row => Object.freeze(row)));

  assert.deepEqual(execute('SELECT sku, note FROM data WHERE ready = true ORDER BY stock DESC LIMIT 4', rows), [
    { sku: 'D', note: null }, { sku: 'B', note: null },
    { sku: 'C', note: 'fragile' }, { sku: 'A', note: null },
  ]);
  for (const [direction, expected] of [
    ['ASC', ['B', 'C', 'D', 'A', 'E']], ['DESC', ['D', 'B', 'C', 'A', 'E']],
  ]) {
    const sorted = execute(`SELECT * FROM data WHERE ready = true ORDER BY stock ${direction}`, rows);
    assert.deepEqual(sorted.map(row => row.sku), expected);
    assert.equal(Object.hasOwn(sorted.at(-1), 'stock'), false);
    assert.notEqual(sorted.at(-1), rows.at(-1));
    sorted.at(-1).sku = 'changed';
    assert.equal(rows.at(-1).sku, 'E');
  }
});

test('comparisons preserve types and treat missing fields as null', () => {
  const rows = [
    { id: 'text', value: '2' }, { id: 'number', value: 2 }, { id: 'ten', value: '10' },
    { id: 'missing' }, { id: 'null', value: null }, { id: 'flag', value: true },
  ];
  for (const [predicate, expected] of [
    ['value = 2', ['number']],
    ["value = '2'", ['text']],
    ['value = null', ['missing', 'null']],
    ['value != null', ['text', 'number', 'ten', 'flag']],
    ["value < '2'", ['ten']],
    ["value <= '2'", ['text', 'ten']],
    ['value > 1 AND value <= 2', ['number']],
    ['value >= true', []],
    ['value >= null', []],
  ]) {
    const selected = execute(`SELECT id FROM data WHERE ${predicate}`, rows);
    assert.deepEqual(selected.map(row => row.id), expected, predicate);
  }
});

test('validates referenced columns across the entire input before filtering', () => {
  const rows = [{}, { sku: 'X' }];
  assert.deepEqual(execute('SELECT sku FROM data', rows), [{ sku: null }, { sku: 'X' }]);
  for (const query of [
    'SELECT SKU FROM data',
    'SELECT * FROM data WHERE absent = null',
    "SELECT sku FROM data WHERE sku = 'none' ORDER BY absent",
    "SELECT SUM(absent) FROM data WHERE sku = 'none'",
    'SELECT toString FROM data',
  ]) {
    assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' }, query);
  }
});

test('handles prototype property names as ordinary data columns', () => {
  const row = JSON.parse('{"__proto__":"first","constructor":"part"}');
  const rows = [Object.create(null), row];
  for (const query of ['SELECT __proto__, constructor FROM data', 'SELECT * FROM data']) {
    const result = execute(query, rows);
    assert.deepEqual(result[1], row);
    assert.equal(Object.getPrototypeOf(result[1]), Object.prototype);
  }
  assert.deepEqual(execute('SELECT constructor FROM data WHERE __proto__ = null', rows), [{ constructor: null }]);
});

test('field lookup uses the same JSON keys as schema discovery and star projection', () => {
  const counted = { sku: 'A', stock: 4 };
  const uncounted = Object.defineProperty({ sku: 'B' }, 'stock', { value: 99 });
  const rows = [uncounted, counted];
  assert.deepEqual(execute('SELECT * FROM data', rows), [{ sku: 'B' }, counted]);
  assert.deepEqual(execute('SELECT sku, stock FROM data ORDER BY stock DESC', rows), [
    counted, { sku: 'B', stock: null },
  ]);
  assert.deepEqual(execute('SELECT sku FROM data WHERE stock = null', rows), [{ sku: 'B' }]);
  assert.deepEqual(execute('SELECT SUM(stock) FROM data', rows), [{ sum: 4 }]);
});

test('aggregates filtered records and applies LIMIT to the aggregate row', () => {
  const rows = [
    { active: true, stock: 5.5 }, { active: true, stock: -2 }, { active: true, stock: null },
    { active: true }, { active: false, stock: 'unknown' },
  ];
  assert.deepEqual(execute('SELECT SUM(stock) FROM data WHERE active = true', rows), [{ sum: 3.5 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE active = true', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(stock) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('empty inputs allow column references and produce empty aggregates', () => {
  assert.deepEqual(execute('SELECT sku FROM data WHERE ready = true ORDER BY stock', []), []);
  assert.deepEqual(execute('SELECT SUM(stock) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(stock) FROM data LIMIT 0', []), []);
});

test('rejects invalid input and unsupported sort values even for a single surviving row', () => {
  for (const rows of [null, {}, [null], [3], [[]], [new Date()], new Array(1), [{ stock: Infinity }]]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
  for (const rows of [[{ stock: true }], [{ stock: {} }], [{ stock: 1 }, { stock: '2' }]]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY stock LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});
