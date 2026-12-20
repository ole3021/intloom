import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from '../src/engine.mjs';

test('WHERE and stable ORDER BY run before projection and LIMIT', () => {
  const rows = Object.freeze([
    { id: 'drop', active: false, score: 'excluded from sorting' },
    { id: 'missing', active: true },
    { id: 'low', active: true, score: -1 },
    { id: 'first', active: true, score: 7, note: 'tie' },
    { id: 'null', active: true, score: null },
    { id: 'second', active: true, score: 7 },
  ].map(row => Object.freeze(row)));
  assert.deepEqual(execute(
    'SELECT id, note FROM data WHERE active = true ORDER BY score DESC LIMIT 3', rows,
  ), [{ id: 'first', note: 'tie' }, { id: 'second', note: null }, { id: 'low', note: null }]);
  const orderedIds = direction => execute(
    `SELECT id FROM data WHERE active = true ORDER BY score ${direction}`, rows,
  ).map(row => row.id);
  assert.deepEqual(orderedIds('ASC'), ['low', 'first', 'second', 'missing', 'null']);
  assert.deepEqual(orderedIds('DESC'), ['first', 'second', 'low', 'missing', 'null']);
});

test('star copies actual own fields and named projections handle prototype keys', () => {
  const row = Object.assign(Object.create(null), JSON.parse('{"__proto__":"field","constructor":2}'));
  const rows = [row, { id: 1 }];
  const copy = execute('SELECT * FROM data', rows);
  assert.notEqual(copy, rows);
  assert.notEqual(copy[0], row);
  assert.deepEqual(copy, [JSON.parse('{"__proto__":"field","constructor":2}'), { id: 1 }]);
  copy[1].id = 8;
  assert.equal(rows[1].id, 1);
  const projected = execute('SELECT __proto__, constructor FROM data', rows);
  assert.deepEqual(projected, JSON.parse(
    '[{"__proto__":"field","constructor":2},{"__proto__":null,"constructor":null}]',
  ));
  assert.equal(Object.getPrototypeOf(projected[0]), Object.prototype);
});

test('predicates use strict equality, null for missing fields and typed comparisons', () => {
  const rows = [2, '2', 10, true, null].map(value => ({ value }));
  rows.push({});
  const values = conditions => execute(
    `SELECT value FROM data WHERE ${conditions}`, rows,
  ).map(row => row.value);
  assert.deepEqual(values('value = 2'), [2]);
  assert.deepEqual(values('value != 2'), ['2', 10, true, null, null]);
  assert.deepEqual(values('value = null'), [null, null]);
  assert.deepEqual(values('value >= 2 AND value < 10'), [2]);
  assert.deepEqual(values('value > 2 AND value <= 10'), [10]);
  assert.deepEqual(values("value > '10'"), ['2']);
  assert.deepEqual(values('value >= true'), []);
  assert.deepEqual(values('value <= null'), []);
});

test('all column references must exist somewhere in the input, even with LIMIT 0', () => {
  const rows = [{ id: 1 }, { score: null }];
  for (const query of [
    'SELECT Score FROM data LIMIT 0',
    'SELECT id FROM data WHERE absent = null',
    'SELECT id FROM data WHERE id = 0 ORDER BY absent',
    'SELECT SUM(absent) FROM data',
    'SELECT toString FROM data',
  ]) {
    assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' }, query);
  }
  assert.deepEqual(execute('SELECT score FROM data WHERE id = 1', rows), [{ score: null }]);
});

test('empty input permits named references and produces the empty aggregates', () => {
  assert.deepEqual(execute('SELECT id FROM data WHERE active = true ORDER BY score DESC', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(score) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT SUM(score) FROM data LIMIT 0', []), []);
});

test('COUNT and SUM aggregate filtered rows before applying LIMIT', () => {
  const rows = [
    { active: false, score: 'excluded' }, { active: true, score: 2.25 }, { active: true },
    { active: true, score: -1.5 }, { active: true, score: null },
  ];
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE active = true', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT SUM(score) FROM data WHERE active = true', rows), [{ sum: 0.75 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(score) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('sort validates every filtered key, including singleton and limited results', () => {
  const query = 'SELECT * FROM data ORDER BY key LIMIT 0';
  for (const keys of [[false], [{}], [1, '1'], [null, true]]) {
    assert.throws(() => execute(query, keys.map(key => ({ key }))), { code: 'QUERY_TYPE_ERROR' });
  }
  const rows = ['2', '10', null].map(key => ({ key }));
  assert.deepEqual(execute('SELECT key FROM data ORDER BY key', rows), [{ key: '10' }, { key: '2' }, { key: null }]);
});

test('malformed rows and non-JSON values are rejected even for COUNT(*)', () => {
  const cycle = {};
  cycle.self = cycle;
  for (const rows of [
    null, {}, [null], [1], [[]], [new Date()], Array(2), [{ x: undefined }],
    [{ x: Infinity }], [{ x: 1n }], [{ x: () => 1 }], [cycle],
  ]) {
    assert.throws(() => execute('SELECT COUNT(*) FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('validation rejects accessors in the input array and in nested JSON arrays', () => {
  let reads = 0;
  const items = Object.defineProperty([], 0, {
    enumerable: true,
    get() { reads++; return { id: 1 }; },
  });
  for (const rows of [items, [{ tags: items }]]) {
    assert.throws(() => execute('SELECT COUNT(*) FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
  assert.equal(reads, 0);
});
