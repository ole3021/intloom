import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { execute } from '../src/engine.mjs';

test('sort uses the filtered rows, preserves ties, and puts missing or null last', () => {
  const rows = Object.freeze([
    { id: 'missing', keep: true },
    { id: 'two-a', keep: true, score: 2 },
    { id: 'excluded', keep: false, score: 'other type' },
    { id: 'one', keep: true, score: 1 },
    { id: 'null', keep: true, score: null },
    { id: 'two-b', keep: true, score: 2 },
  ].map(Object.freeze));
  const base = 'SELECT id FROM data WHERE keep = true ORDER BY score';
  assert.deepEqual(execute(base, rows), ['one', 'two-a', 'two-b', 'missing', 'null'].map(id => ({ id })));
  assert.deepEqual(execute(base + ' DESC LIMIT 4', rows), ['two-a', 'two-b', 'one', 'missing'].map(id => ({ id })));
});

test('star copies each record and named projections fill only the requested missing keys', () => {
  const rows = [{ a: 1 }, Object.assign(Object.create(null), { b: false })];
  const copy = execute('SELECT * FROM data', rows);
  assert.notEqual(copy, rows);
  assert.notEqual(copy[0], rows[0]);
  assert.notEqual(copy[1], rows[1]);
  assert.deepEqual(copy, [{ a: 1 }, { b: false }]);
  copy[0].a = 12;
  assert.deepEqual(execute('SELECT b, a FROM data', rows), [{ b: null, a: 1 }, { b: false, a: null }]);
});

test('queries plain JSON records created in another JavaScript context', () => {
  const json = JSON.stringify([
    { title: "O'Brien", score: 2, id: 1 },
    { title: 'Other', score: 'excluded', id: 2 },
    { title: "O'Brien", id: 3 },
    { title: "O'Brien", score: 2, id: 4 },
  ]);
  const rows = runInNewContext('JSON.parse(json)', { json });
  const query = "select id, score from data where title='O''Brien' order by score desc";
  assert.deepEqual(execute(query, rows), [
    { id: 1, score: 2 }, { id: 4, score: 2 }, { id: 3, score: null },
  ]);
  assert.equal(JSON.stringify(rows), json);
});

test('only own fields contribute to the schema, including prototype-like column names', () => {
  const first = JSON.parse('{"__proto__":"value","constructor":"own"}');
  const rows = [first, {}];
  const result = execute('SELECT __proto__, constructor FROM data', rows);
  assert.deepEqual(result, [first, { ['__proto__']: null, constructor: null }]);
  assert.equal(Object.getPrototypeOf(result[0]), Object.prototype);
  assert.throws(() => execute('SELECT toString FROM data', rows), { code: 'UNKNOWN_COLUMN' });
});

test('predicates use strict types, lexical string order, null for missing, and AND', () => {
  const rows = [1, '1', false, null, undefined, true, 2, '10'].map((v, id) =>
    v === undefined ? { id } : { id, v }
  );
  const cases = [
    ['v = null', [3, 4]],
    ['v != 1 AND v != null', [1, 2, 5, 6, 7]],
    ['v < 2', [0]],
    ['v >= 1 AND v <= 2', [0, 6]],
    ["v > '1'", [7]],
    ['v >= false', []],
    ['v <= null', []],
  ];
  for (const [predicate, expected] of cases) {
    assert.deepEqual(execute('SELECT id FROM data WHERE ' + predicate, rows), expected.map(id => ({ id })), predicate);
  }
});

test('string sort is lexical and preserves equal and nullish keys', () => {
  const rows = [{ k: '2' }, { k: '10' }, {}, { k: null }];
  assert.deepEqual(execute('SELECT * FROM data ORDER BY k', rows), [{ k: '10' }, { k: '2' }, {}, { k: null }]);
});

test('sort validates the whole filtered column even for one row or LIMIT 0', () => {
  for (const rows of [[{ k: true }], [{ k: 1 }, { k: '1' }], [{ k: {} }]]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY k LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('aggregates use filtered records and apply LIMIT to the result', () => {
  const rows = [
    { active: true, n: 1.5 }, { active: true, n: null }, { active: true },
    { active: true, n: -4 }, { active: false, n: 'ignored' },
  ];
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE active = true', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT SUM(n) FROM data WHERE active = true LIMIT 1', rows), [{ sum: -2.5 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(n) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  assert.deepEqual(execute('SELECT SUM(n) FROM data WHERE n = null', rows), [{ sum: 0 }]);
});

test('empty inputs bypass column checks and produce the empty aggregate', () => {
  assert.deepEqual(execute('SELECT x FROM data WHERE y = 1 ORDER BY z', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(n) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT SUM(n) FROM data LIMIT 0', []), []);
});

test('every referenced column is checked against the full input before filtering', () => {
  const rows = [{ score: 1 }, {}];
  for (const query of [
    'SELECT Score FROM data LIMIT 0',
    'SELECT * FROM data WHERE score > 10 AND x = 1',
    'SELECT * FROM data WHERE score > 10 ORDER BY x',
    'SELECT SUM(x) FROM data WHERE score > 10',
  ]) {
    assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' }, query);
  }
});

test('invalid input raises a typed Error, even when no rows would be returned', () => {
  class RecordLike { n = 1; }
  const inputs = [
    null, {}, [null], [3], [[]], [new RecordLike()], new Array(1),
    [{ v: undefined }], [{ v: NaN }], [{ v: Infinity }], [{ v: 1n }],
  ];
  for (const input of inputs) {
    assert.throws(() => execute('SELECT * FROM data LIMIT 0', input), { name: 'Error', code: 'QUERY_TYPE_ERROR' });
  }
});
