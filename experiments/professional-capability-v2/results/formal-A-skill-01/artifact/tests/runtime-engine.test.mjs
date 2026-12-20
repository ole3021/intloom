import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { execute } from '../src/engine.mjs';

test('plain JSON records created in a different realm work through the public API', () => {
  const rows = runInNewContext(`JSON.parse('[{"id":"a","score":1},{"id":"b","score":3},{"id":"c"}]')`);
  const original = JSON.stringify(rows);
  assert.deepEqual(execute('SELECT id FROM data WHERE score >= 1 ORDER BY score DESC LIMIT 1', rows), [
    { id: 'b' },
  ]);
  assert.equal(JSON.stringify(rows), original);
  assert.throws(() => execute('SELECT * FROM data', runInNewContext('[new (class Row {})()]')), {
    code: 'QUERY_TYPE_ERROR',
  });
});

test('filter, stable sort on an unprojected column, project, and limit', () => {
  const rows = Object.freeze([
    { id: 'missing', active: true },
    { id: 'first', active: true, score: 2 },
    { id: 'null', active: true, score: null },
    { id: 'high', active: true, score: 10 },
    { id: 'excluded', active: false, score: 'unranked' },
    { id: 'second', active: true, score: 2 },
  ].map(Object.freeze));
  const query = 'SELECT id FROM data WHERE active = true ORDER BY score';
  assert.deepEqual(execute(query, rows).map(r => r.id), ['first', 'second', 'high', 'missing', 'null']);
  assert.deepEqual(execute(query + ' DESC LIMIT 4', rows).map(r => r.id), ['high', 'first', 'second', 'missing']);
});

test('wildcard copies records and preserves actual fields, named columns fill missing values', () => {
  const rows = [{ id: 1, score: 9 }, { id: 2 }];
  const copies = execute('SELECT * FROM data', rows);
  assert.deepEqual(copies, rows);
  assert.notStrictEqual(copies, rows);
  for (const [i, copy] of copies.entries()) assert.notStrictEqual(copy, rows[i]);
  copies[0].score = 4;
  assert.equal(rows[0].score, 9);
  assert.deepEqual(execute('SELECT score, id FROM data', rows), [{ score: 9, id: 1 }, { score: null, id: 2 }]);
});

test('record keys take precedence over inherited JavaScript names', () => {
  const rows = [JSON.parse('{"__proto__":1,"constructor":2}'), Object.assign(Object.create(null), { id: 3 })];
  const result = execute('SELECT __proto__, constructor FROM data ORDER BY __proto__', rows);
  assert.deepEqual(result, [
    JSON.parse('{"__proto__":1,"constructor":2}'),
    JSON.parse('{"__proto__":null,"constructor":null}'),
  ]);
  assert.throws(() => execute('SELECT toString FROM data', rows), { code: 'UNKNOWN_COLUMN' });
});

test('predicates compare strictly, handle nulls, and combine with AND', () => {
  const rows = [{ x: 2 }, { x: '2' }, { x: false }, {}, { x: null }, { x: 10 }];
  const query = 'SELECT x FROM data WHERE ';
  assert.deepEqual(execute(query + 'x = null', rows), [{ x: null }, { x: null }]);
  assert.deepEqual(execute(query + 'x != 2 AND x < 11', rows), [{ x: 10 }]);
  assert.deepEqual(execute(query + "x >= '2'", rows), [{ x: '2' }]);
  assert.deepEqual(execute(query + 'x <= false', rows), []);
  assert.deepEqual(execute(query + 'x > null', rows), []);
});

test('string sorting uses lexical order and keeps nulls last', () => {
  assert.deepEqual(execute('SELECT x FROM data ORDER BY x DESC', [{ x: '10' }, {}, { x: '2' }]), [
    { x: '2' }, { x: '10' }, { x: null },
  ]);
});

test('unknown columns are checked against all input rows, even for empty results', () => {
  const rows = [{ id: 1 }, { title: 'known' }];
  assert.deepEqual(execute('SELECT title FROM data WHERE id = 1', rows), [{ title: null }]);
  for (const sql of [
    'SELECT Title FROM data LIMIT 0',
    'SELECT * FROM data WHERE absent = null',
    'SELECT id FROM data WHERE id = 0 ORDER BY absent',
    'SELECT SUM(absent) FROM data WHERE id = 0',
  ]) {
    assert.throws(() => execute(sql, rows), { code: 'UNKNOWN_COLUMN' }, sql);
  }
});

test('empty input skips schema checks for every clause', () => {
  assert.deepEqual(execute('SELECT a FROM data WHERE b > 1 ORDER BY c', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(x) FROM data', []), [{ sum: 0 }]);
});

test('aggregate filtered rows before applying LIMIT', () => {
  const rows = [{ x: 4.5 }, {}, { x: null }, { x: -2 }, { x: 'skip' }];
  assert.deepEqual(execute("SELECT SUM(x) FROM data WHERE x != 'skip'", rows), [{ sum: 2.5 }]);
  assert.deepEqual(execute('SELECT SUM(x) FROM data WHERE x > 9', rows), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE x = null LIMIT 1', rows), [{ count: 2 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(x) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('reject invalid sort keys even when sorting needs no comparisons', () => {
  for (const rows of [[{ x: false }], [{ x: {} }, {}], [{ x: 1 }, { x: '1' }]]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY x LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('reject invalid containers, records and non-JSON values', () => {
  const cyclic = {};
  cyclic.self = cyclic;
  for (const rows of [null, {}, '[]', [null], [[]], [new Date()], [5], Array(1),
    [{ x: undefined }], [{ x: Infinity }], [{ x: 1n }], [cyclic]]) {
    assert.throws(() => execute('SELECT * FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});
