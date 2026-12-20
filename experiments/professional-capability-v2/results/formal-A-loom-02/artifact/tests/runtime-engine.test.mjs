import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from '../src/engine.mjs';

test('filters with AND, stably sorts by an unprojected column, and limits the result', () => {
  const rows = Object.freeze([
    { name: 'first tie', rank: 3, active: true },
    { name: 'low', rank: 1, active: true },
    { name: 'second tie', rank: 3, active: true },
    { name: 'inactive', rank: 7, active: false },
    { name: 'high', rank: 5, active: true },
    { name: 'last', rank: 2, active: true },
  ].map(Object.freeze));
  const query = 'SELECT name FROM data WHERE active = true AND rank >= 2 ORDER BY rank DESC LIMIT 3';
  assert.deepEqual(execute(query, rows), [{ name: 'high' }, { name: 'first tie' }, { name: 'second tie' }]);
});

test('null and missing sort last in both directions and project as null', () => {
  const rows = [{ id: 1 }, { id: 2, rank: 'Z' }, { id: 3, rank: null }, { id: 4, rank: 'a' }];
  const tail = [{ id: 1, rank: null }, { id: 3, rank: null }];
  assert.deepEqual(execute('SELECT id, rank FROM data ORDER BY rank ASC', rows), [rows[1], rows[3], ...tail]);
  assert.deepEqual(execute('SELECT id, rank FROM data ORDER BY rank DESC', rows), [rows[3], rows[1], ...tail]);
});

test('predicates compare like types and normalize missing fields to null', () => {
  const rows = [
    { id: 0 }, { id: 1, value: null }, { id: 2, value: 2 }, { id: 3, value: '2' },
    { id: 4, value: true }, { id: 5, value: 3 }, { id: 6, value: '10' },
  ];
  for (const [predicate, ids] of [
    ['= null', [0, 1]], ['!= null', [2, 3, 4, 5, 6]], ['= 2', [2]], ['= true', [4]],
    ['> 2', [5]], ['>= 2', [2, 5]], ['< 3', [2]], ['<= 2', [2]],
    ["< '2'", [6]], ['>= true', []], ['<= null', []],
  ]) {
    assert.deepEqual(execute(`SELECT id FROM data WHERE value ${predicate}`, rows), ids.map(id => ({ id })), predicate);
  }
});

test('star copies each record, preserving missing fields and the original order', () => {
  const rows = [{ a: 1 }, { b: 2 }];
  const result = execute('SELECT * FROM data', rows);
  assert.deepEqual(result, rows);
  assert.notEqual(result, rows);
  result.forEach((row, i) => assert.notEqual(row, rows[i]));
  result[0].a = 10;
  result.reverse();
  assert.deepEqual(rows, [{ a: 1 }, { b: 2 }]);
});

test('column lookup and projection treat prototype names as ordinary data keys', () => {
  const row = JSON.parse('{"__proto__":"value","constructor":3}');
  const result = execute('SELECT __proto__, constructor FROM data', [row, Object.create(null)]);
  assert.deepEqual(result, [row, JSON.parse('{"__proto__":null,"constructor":null}')]);
  assert.equal(Object.getPrototypeOf(result[0]), Object.prototype);
  assert.throws(() => execute('SELECT toString FROM data', [{}]), { code: 'UNKNOWN_COLUMN' });
});

test('resolves every column against the whole input schema before filtering or limiting', () => {
  const rows = [{ id: 1, missing: 3 }];
  for (const query of [
    'SELECT Missing FROM data LIMIT 0',
    'SELECT COUNT(*) FROM data WHERE Missing != null',
    'SELECT * FROM data WHERE id = -1 ORDER BY Missing',
    'SELECT SUM(Missing) FROM data',
  ]) {
    assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' }, query);
  }
  assert.deepEqual(execute('SELECT n FROM data WHERE keep = true', [{ keep: true }, { n: 1 }]), [{ n: null }]);
});

test('empty tables allow all column references and produce empty aggregates', () => {
  assert.deepEqual(execute('SELECT id FROM data WHERE keep = true ORDER BY n', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE keep = true', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(n) FROM data WHERE keep = true LIMIT 1', []), [{ sum: 0 }]);
});

test('aggregates operate on filtered rows, skipping nulls only for SUM', () => {
  const rows = [
    { n: -1.5, keep: true }, { keep: true }, { n: null, keep: true }, { n: 3, keep: true },
    { n: 'excluded', keep: false },
  ];
  const sum = 'SELECT SUM(n) FROM data WHERE keep = true LIMIT 1';
  assert.deepEqual(execute(sum, rows), [{ sum: 1.5 }]);
  assert.deepEqual(execute(sum, [{ n: null, keep: true }]), [{ sum: 0 }]);
  assert.deepEqual(execute(sum, [{ n: 7, keep: false }]), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE keep = true', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.deepEqual(execute('SELECT SUM(n) FROM data LIMIT 0', [{ n: 7 }]), []);
  assert.throws(() => execute('SELECT SUM(n) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  assert.throws(() => execute('SELECT SUM(n) FROM data ORDER BY n', []), { code: 'SQL_PARSE_ERROR' });
});

test('sort type checks include singletons and precede LIMIT', () => {
  const query = 'SELECT * FROM data ORDER BY value LIMIT 0';
  for (const rows of [
    [{ value: false }], [{ value: {} }], [{ value: 1 }, { value: null }, { value: '1' }],
  ]) {
    assert.throws(() => execute(query, rows), { code: 'QUERY_TYPE_ERROR' });
  }
  const rows = [{ id: 1, value: 1, keep: true }, { id: 2, value: false, keep: false }];
  assert.deepEqual(execute('SELECT id FROM data WHERE keep = true ORDER BY value', rows), [{ id: 1 }]);
});

test('invalid row containers, row types and non-JSON values raise a typed error', () => {
  const circular = {};
  circular.self = circular;
  for (const rows of [
    null, {}, '[]', [null], [1], [[]], [new Date()], Array(1), [{ x: undefined }],
    [{ x: Infinity }], [{ x: NaN }], [{ x: 1n }], [circular],
  ]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('array accessors are invalid JSON data and are never invoked', () => {
  const array = [];
  let reads = 0;
  Object.defineProperty(array, '0', { enumerable: true, get() { reads++; return {}; } });
  for (const rows of [array, [{ items: array }]]) {
    assert.throws(() => execute('SELECT COUNT(*) FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
  assert.equal(reads, 0);
});
