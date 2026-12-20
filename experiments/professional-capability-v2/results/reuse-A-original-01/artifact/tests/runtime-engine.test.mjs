import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from '../src/engine.mjs';

test('ordering is stable, keeps nulls last, and can use fields outside the projection', () => {
  const rows = Object.freeze([
    { id: 'missing' }, { id: 'high', score: 10 }, { id: 'first', score: 2 },
    { id: 'null', score: null }, { id: 'second', score: 2 },
  ].map(Object.freeze));
  assert.deepEqual(execute('SELECT id FROM data ORDER BY score', rows), [
    { id: 'first' }, { id: 'second' }, { id: 'high' }, { id: 'missing' }, { id: 'null' },
  ]);
  assert.deepEqual(execute('SELECT id FROM data ORDER BY score DESC LIMIT 4', rows), [
    { id: 'high' }, { id: 'first' }, { id: 'second' }, { id: 'missing' },
  ]);
});

test('star copies actual fields and named projections include missing fields', () => {
  const rows = [{ id: 1, score: null }, { id: 2 }];
  const all = execute('SELECT * FROM data', rows);
  assert.deepEqual(all, rows);
  assert.notEqual(all, rows);
  all[1].score = 4;
  assert.deepEqual(rows[1], { id: 2 });
  assert.deepEqual(execute('SELECT id, score FROM data', rows), [
    { id: 1, score: null }, { id: 2, score: null },
  ]);
});

test('WHERE uses strict equality, missing-as-null, and type-specific comparisons', () => {
  const rows = [
    { v: 3 }, { v: '3' }, { v: 2 }, { v: true }, {}, { v: null }, { v: false },
  ];
  assert.deepEqual(execute('SELECT * FROM data WHERE v = 3', rows), [{ v: 3 }]);
  assert.deepEqual(execute('SELECT * FROM data WHERE v >= 2 AND v != 3', rows), [{ v: 2 }]);
  assert.deepEqual(execute("SELECT * FROM data WHERE v > '20'", rows), [{ v: '3' }]);
  assert.deepEqual(execute('SELECT * FROM data WHERE v = null', rows), [{}, { v: null }]);
  assert.deepEqual(execute('SELECT * FROM data WHERE v <= false', rows), []);
  assert.deepEqual(execute('SELECT * FROM data WHERE v < null', rows), []);
});

test('column checks use every input row before WHERE or LIMIT', () => {
  const rows = [{}, { score: 2 }];
  assert.deepEqual(execute('SELECT score FROM data LIMIT 1', rows), [{ score: null }]);
  for (const query of [
    'SELECT Score FROM data LIMIT 0',
    'SELECT COUNT(*) FROM data WHERE absent = 1',
    'SELECT * FROM data WHERE score = 9 ORDER BY absent',
    'SELECT SUM(absent) FROM data WHERE score = 9',
  ]) assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' });
});

test('empty input skips unknown-column checks and returns empty aggregates', () => {
  assert.deepEqual(execute('SELECT id FROM data WHERE v = true ORDER BY rank', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(v) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT SUM(v) FROM data LIMIT 0', []), []);
});

test('COUNT and SUM use filtered rows, with nulls skipped only by SUM', () => {
  const rows = [{ v: -2.5 }, { v: 5 }, { v: null }, {}, { v: 'omit', skip: true }];
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE skip != true', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE skip != true', rows), [{ sum: 2.5 }]);
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE v = null', rows), [{ sum: 0 }]);
  assert.throws(() => execute('SELECT SUM(v) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('sort type validation covers the full filtered set even with a small LIMIT', () => {
  const query = 'SELECT * FROM data ORDER BY v LIMIT 1';
  for (const rows of [[{ v: true }], [{ v: 1 }, { v: null }, { v: '2' }], [{ v: {} }]]) {
    assert.throws(() => execute(query, rows), { code: 'QUERY_TYPE_ERROR' });
  }
  assert.deepEqual(execute('SELECT * FROM data WHERE v > 0 ORDER BY v', [
    { v: true }, { v: 2 }, { v: '4' }, { v: 1 },
  ]), [{ v: 1 }, { v: 2 }]);
});

test('invalid row containers and non-JSON field values raise typed errors', () => {
  for (const rows of [
    null, {}, [null], [[]], [1], [new Date()], new Array(1),
    [{ invalid: undefined }], [{ invalid: NaN }], [{ invalid: Infinity }], [{ invalid: 1n }],
  ]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('column lookup respects own properties, including prototype-sensitive names', () => {
  const row = JSON.parse('{"__proto__":"sku","constructor":"value"}');
  const projection = execute('SELECT __proto__, constructor FROM data', [row, {}]);
  assert.deepEqual(projection, [row, JSON.parse('{"__proto__":null,"constructor":null}')]);
  assert.deepEqual(execute('SELECT * FROM data WHERE constructor = null', [row, {}]), [{}]);
  assert.throws(() => execute('SELECT toString FROM data', [{}]), { code: 'UNKNOWN_COLUMN' });
  const plain = Object.assign(Object.create(null), { id: 1 });
  assert.deepEqual(execute('SELECT * FROM data', [plain]), [{ id: 1 }]);
});

test('named projection and SUM use the same enumerable fields as JSON and star', () => {
  const item = { sku: 'A' };
  Object.defineProperty(item, 'stock', { value: 7 });
  const rows = [item, { sku: 'B', stock: 2 }];
  assert.deepEqual(execute('SELECT * FROM data', rows), [{ sku: 'A' }, { sku: 'B', stock: 2 }]);
  assert.deepEqual(execute('SELECT stock FROM data', rows), [{ stock: null }, { stock: 2 }]);
  assert.deepEqual(execute('SELECT SUM(stock) FROM data', rows), [{ sum: 2 }]);
});
