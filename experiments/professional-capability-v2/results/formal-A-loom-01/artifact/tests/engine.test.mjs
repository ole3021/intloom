import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { execute } from '../src/engine.mjs';

test('filter, stable sort, project missing fields, and limit without changing the input', () => {
  const rows = Object.freeze([
    { id: 'missing', active: true },
    { id: 'first', active: true, score: 2, title: 'A' },
    { id: 'ignored', active: false, score: 'unranked' },
    { id: 'second', active: true, score: 2 },
    { id: 'null', active: true, score: null },
    { id: 'last', active: true, score: 1 },
  ].map(Object.freeze));
  const original = structuredClone(rows);
  assert.deepEqual(execute(
    'SELECT id, title FROM data WHERE active = true ORDER BY score DESC LIMIT 4', rows
  ), [
    { id: 'first', title: 'A' }, { id: 'second', title: null },
    { id: 'last', title: null }, { id: 'missing', title: null },
  ]);
  assert.deepEqual(execute('SELECT id FROM data WHERE active = true ORDER BY score', rows), [
    { id: 'last' }, { id: 'first' }, { id: 'second' }, { id: 'missing' }, { id: 'null' },
  ]);
  const copies = execute('SELECT * FROM data', rows);
  assert.deepEqual(copies, original);
  assert.notEqual(copies, rows);
  for (let i = 0; i < rows.length; i++) assert.notEqual(copies[i], rows[i]);
  assert.deepEqual(rows, original);
});

test('predicates distinguish types and normalize missing fields to null', () => {
  const rows = [
    { id: 0 }, { id: 1, x: null }, { id: 2, x: 3 },
    { id: 3, x: '3' }, { id: 4, x: true }, { id: 5, x: '20' },
  ];
  for (const [condition, ids] of [
    ['x = null', [0, 1]], ['x != 3', [0, 1, 3, 4, 5]], ['x = true', [4]],
    ['x >= 3', [2]], ['x > 3', []], ['x <= true', []],
    ["x < '3'", [5]], ["x >= '20' AND x <= '3'", [3, 5]],
  ]) {
    const result = execute(`SELECT id FROM data WHERE ${condition}`, rows);
    assert.deepEqual(result, ids.map(id => ({ id })), condition);
  }
});

test('schema checks cover every referenced column before filtering or limiting', () => {
  for (const query of [
    'SELECT missing FROM data LIMIT 0',
    'SELECT * FROM data WHERE id = 999 AND missing = null',
    'SELECT * FROM data WHERE id = 999 ORDER BY missing',
    'SELECT SUM(missing) FROM data',
    'SELECT constructor FROM data',
  ]) {
    assert.throws(() => execute(query, [{ id: 1 }]), { code: 'UNKNOWN_COLUMN' }, query);
  }
});

test('only own fields participate, including names also found on object prototypes', () => {
  const rows = [Object.create(null), JSON.parse('{"__proto__":"value","constructor":5}')];
  const result = execute('SELECT __proto__, constructor FROM data', rows);
  assert.deepEqual(result, [
    JSON.parse('{"__proto__":null,"constructor":null}'), rows[1],
  ]);
  assert.equal(Object.getPrototypeOf(result[1]), Object.prototype);
});

test('sorting validates all filtered keys, even for a singleton or LIMIT 0', () => {
  for (const rows of [[{ x: false }], [{ x: null }, { x: {} }], [{ x: 1 }, { x: '2' }]]) {
    assert.throws(() => execute('SELECT * FROM data ORDER BY x LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
  }
  const rows = [{ x: 'b' }, { x: 'aa' }, {}, { x: 'a' }];
  assert.deepEqual(execute('SELECT x FROM data ORDER BY x', rows), [
    { x: 'a' }, { x: 'aa' }, { x: 'b' }, { x: null },
  ]);
});

test('aggregates use filtered rows and apply LIMIT to their result', () => {
  const rows = [{ x: -1.25 }, { x: 4 }, {}, { x: null }, { x: '4' }];
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE x = null', rows), [{ count: 2 }]);
  assert.deepEqual(execute("SELECT SUM(x) FROM data WHERE x != '4'", rows), [{ sum: 2.75 }]);
  assert.deepEqual(execute('SELECT SUM(x) FROM data WHERE x = null', rows), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(x) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('empty input permits unknown names in all clauses', () => {
  assert.deepEqual(execute('SELECT a FROM data WHERE b = true ORDER BY c', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(missing) FROM data', []), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT SUM(missing) FROM data LIMIT 0', []), []);
});

test('invalid containers, rows, and non-JSON values raise a typed error', () => {
  const cycle = {};
  cycle.self = cycle;
  for (const input of [
    null, {}, [null], [1], [[]], [new Date()], Array(1),
    [{ x: undefined }], [{ x: NaN }], [{ x: Infinity }], [{ x: 1n }], [cycle],
  ]) {
    assert.throws(() => execute('SELECT * FROM data', input), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('plain records parsed in another JavaScript realm can be queried', () => {
  const rows = runInNewContext('JSON.parse(\'[{"id":"a","score":2},{"id":"b","score":3}]\')');
  assert.deepEqual(execute('SELECT id FROM data ORDER BY score DESC', rows), [
    { id: 'b' }, { id: 'a' },
  ]);
  const instances = runInNewContext('[new (class Row { id = "a"; })()]');
  assert.throws(() => execute('SELECT * FROM data', instances), { code: 'QUERY_TYPE_ERROR' });
});

test('an accessor in the input array raises a typed error without invoking the getter', () => {
  let reads = 0;
  const rows = Object.defineProperty([], 0, {
    enumerable: true,
    get() { reads++; return { id: 1 }; },
  });
  assert.throws(() => execute('SELECT id FROM data', rows), { code: 'QUERY_TYPE_ERROR' });
  assert.equal(reads, 0);
});
