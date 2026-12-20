import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { execute } from '../src/engine.mjs';

test('filters before sorting, then returns the requested fields and limit', () => {
  const rows = [
    { id: 'low', score: 1, active: true },
    { id: 'first tie', score: 3, active: true },
    { id: 'inactive', score: 20, active: false },
    { id: 'second tie', score: 3, active: true },
    { id: 'top', score: 10, active: true },
    { id: 'last', score: 2, active: true },
    { id: 'missing', active: true },
  ];
  const query = 'SELECT id, score FROM data WHERE active = true AND score >= 2 ORDER BY score DESC LIMIT 3';
  assert.deepEqual(execute(query, rows), [
    { id: 'top', score: 10 }, { id: 'first tie', score: 3 }, { id: 'second tie', score: 3 },
  ]);
});

test('sorts strings stably and places null and missing values last in either direction', () => {
  const rows = Object.freeze([
    { id: 1 }, { id: 2, k: 'b' }, { id: 3, k: null }, { id: 4, k: 'aa' }, { id: 5, k: 'b' },
  ].map(row => Object.freeze(row)));
  const asc = execute('SELECT * FROM data ORDER BY k', rows);
  const desc = execute('SELECT * FROM data ORDER BY k DESC', rows);
  assert.deepEqual(asc, [rows[3], rows[1], rows[4], rows[0], rows[2]]);
  assert.deepEqual(desc, [rows[1], rows[4], rows[3], rows[0], rows[2]]);
  assert.notEqual(asc, rows);
  assert.notEqual(asc[3], rows[0]);
  asc[3].id = 42;
  assert.equal(rows[0].id, 1);
});

test('treats prototype names as ordinary own columns, including when missing', () => {
  const row = JSON.parse('{"__proto__":"literal","constructor":false}');
  const other = Object.create(null);
  other.id = 2;
  const result = execute('SELECT __proto__, constructor FROM data', [row, other]);
  assert.deepEqual(result, [row, JSON.parse('{"__proto__":null,"constructor":null}')]);
  assert.equal(Object.getPrototypeOf(result[0]), Object.prototype);
  assert.deepEqual(execute('SELECT * FROM data', [row]), [row]);
  assert.throws(() => execute('SELECT toString FROM data', [row]), { code: 'UNKNOWN_COLUMN' });
});

test('predicates use strict equality, null for missing, and comparable types only', () => {
  const rows = [{}, { v: null }, { v: 2 }, { v: '2' }, { v: true }, { v: 3 }];
  const values = clause => execute(`SELECT v FROM data WHERE v ${clause}`, rows).map(row => row.v);
  assert.deepEqual(values('= null'), [null, null]);
  assert.deepEqual(values('!= 2'), [null, null, '2', true, 3]);
  assert.deepEqual(values('> 2'), [3]);
  assert.deepEqual(values('<= 2'), [2]);
  assert.deepEqual(values("< '3'"), ['2']);
  assert.deepEqual(values('>= true'), []);
  assert.deepEqual(values('<= null'), []);
});

test('validates every column against the full data set before filtering', () => {
  const rows = [{ score: 1 }, { name: 'known', score: 2 }];
  for (const query of [
    'SELECT absent FROM data WHERE score < 0',
    'SELECT * FROM data WHERE score < 0 AND absent = null',
    'SELECT name FROM data WHERE score < 0 ORDER BY absent',
    'SELECT SUM(absent) FROM data LIMIT 0',
  ]) {
    assert.throws(() => execute(query, rows), { code: 'UNKNOWN_COLUMN' });
  }
  assert.deepEqual(execute('SELECT name FROM data WHERE score = 1', rows), [{ name: null }]);
});

test('validates every surviving sort value even with a singleton or LIMIT 0', () => {
  for (const keys of [[true], [null, false], [1, '2'], [{}]]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY k LIMIT 0', keys.map(k => ({ k }))), {
      code: 'QUERY_TYPE_ERROR',
    });
  }
  const rows = [{ k: true }, { k: 'x', active: true }];
  assert.deepEqual(execute('SELECT k FROM data WHERE active = true ORDER BY k', rows), [{ k: 'x' }]);
});

test('aggregates filtered rows and applies LIMIT to the aggregate result', () => {
  const rows = [{ k: 2.5 }, { k: null }, {}, { k: -1, active: true }, { k: 'bad', active: false }];
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE k = null', rows), [{ count: 2 }]);
  assert.deepEqual(execute('SELECT SUM(k) FROM data WHERE active != false LIMIT 1', rows), [{ sum: 1.5 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.deepEqual(execute('SELECT SUM(k) FROM data WHERE active = true LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(k) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  assert.throws(() => execute('SELECT COUNT(*) FROM data ORDER BY k', rows), { code: 'SQL_PARSE_ERROR' });
});

test('returns empty projections and aggregate identities for empty inputs', () => {
  assert.deepEqual(execute('SELECT missing FROM data WHERE x = 1 ORDER BY y', []), []);
  assert.deepEqual(execute('SELECT SUM(missing) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(k) FROM data WHERE k > 2', [{ k: 1 }]), [{ sum: 0 }]);
});

test('requires an array of plain flat JSON records', () => {
  for (const input of [
    null, {}, [null], [42], [[]], [new Date()], new Array(1),
    [new (class Row { score = 2; })()], [Object.create(Object.create(null))],
    [{ v: undefined }], [{ v: NaN }], [{ v: 1n }], [{ v: ['nested'] }],
  ]) {
    assert.throws(() => execute('SELECT * FROM data', input), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('accepts plain JSON records parsed in another JavaScript realm', () => {
  const rows = runInNewContext('JSON.parse(json)', { json: '[{"score":10},{"score":5},{}]' });
  assert.deepEqual(execute('SELECT SUM(score) FROM data WHERE score < 10', rows), [{ sum: 5 }]);
});
