import assert from 'node:assert/strict';
import test from 'node:test';
import { execute } from '../src/engine.mjs';

test('WHERE and ORDER BY use source columns, ties are stable, and LIMIT selects the sorted prefix', () => {
  const rows = Object.freeze([
    { id: 'missing', keep: true },
    { id: 'first', keep: true, rank: 2 },
    { id: 'discarded', keep: false, rank: 'unused' },
    { id: 'skip', keep: true, rank: 'unused' },
    { id: 'second', keep: true, rank: 2 },
    { id: 'null', keep: true, rank: null },
    { id: 'largest', keep: true, rank: 10 },
  ].map(Object.freeze));
  const snapshot = structuredClone(rows);
  const base = "SELECT id FROM data WHERE keep = true AND id != 'skip' ORDER BY rank";
  assert.deepEqual(execute(base + ' DESC LIMIT 4', rows), [
    { id: 'largest' }, { id: 'first' }, { id: 'second' }, { id: 'missing' },
  ]);
  assert.deepEqual(execute(base, rows), [
    { id: 'first' }, { id: 'second' }, { id: 'largest' }, { id: 'missing' }, { id: 'null' },
  ]);
  assert.deepEqual(rows, snapshot);
});

test('ordering uses lexical string comparison and puts null last', () => {
  assert.deepEqual(execute('SELECT v FROM data ORDER BY v DESC', [
    {}, { v: '2' }, { v: 'A' }, { v: '10' },
  ]), [{ v: 'A' }, { v: '2' }, { v: '10' }, { v: null }]);
});

test('predicates compare strictly without numeric or boolean coercion', () => {
  const rows = [
    { id: 'two', v: 2 }, { id: 'three', v: 3 }, { id: 'string', v: '2' },
    { id: 'boolean', v: true }, { id: 'missing' }, { id: 'null', v: null },
  ];
  const cases = [
    ['= 2', ['two']], ['!= 2', ['three', 'string', 'boolean', 'missing', 'null']],
    ['< 3', ['two']], ['<= 2', ['two']], ['> 2', ['three']], ['>= 3', ['three']],
    ["< '3'", ['string']], ['>= true', []], ['<= null', []], ['= null', ['missing', 'null']],
  ];
  for (const [condition, ids] of cases) {
    const result = execute('SELECT id FROM data WHERE v ' + condition, rows);
    assert.deepEqual(result.map(row => row.id), ids, condition);
  }
});

test('projection and star copy own fields, including names shared with Object.prototype', () => {
  const row = Object.assign(Object.create(null), JSON.parse('{"__proto__":"own","constructor":1}'));
  const rows = [row, { other: 'ok' }];
  const copies = execute('SELECT * FROM data', rows);
  assert.notEqual(copies, rows);
  assert.notEqual(copies[0], row);
  assert.notEqual(copies[1], rows[1]);
  assert.deepEqual(copies, [JSON.parse('{"__proto__":"own","constructor":1}'), { other: 'ok' }]);
  const projected = execute('SELECT __proto__, constructor FROM data', rows);
  assert.deepEqual(projected, [
    JSON.parse('{"__proto__":"own","constructor":1}'),
    JSON.parse('{"__proto__":null,"constructor":null}'),
  ]);
});

test('column validation uses all input rows before filtering, ordering or limiting', () => {
  const rows = [{ id: 1 }, { late: 'value' }];
  assert.deepEqual(execute('SELECT late FROM data WHERE id = 1', rows), [{ late: null }]);
  for (const sql of [
    'SELECT toString FROM data LIMIT 0',
    'SELECT id FROM data WHERE missing = null',
    'SELECT * FROM data WHERE id = 0 ORDER BY missing',
    'SELECT SUM(missing) FROM data LIMIT 0',
  ]) {
    assert.throws(() => execute(sql, rows), { code: 'UNKNOWN_COLUMN' }, sql);
  }
  assert.deepEqual(execute('SELECT missing FROM data ORDER BY missing', []), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE missing > 0', []), [{ count: 0 }]);
  assert.deepEqual(execute('SELECT SUM(missing) FROM data', []), [{ sum: 0 }]);
});

test('ORDER BY validates the filtered column even for a singleton or LIMIT 0', () => {
  const sql = 'SELECT * FROM data ORDER BY v LIMIT 0';
  for (const values of [[3, '3'], [true], [{}], [null, []]]) {
    assert.throws(() => execute(sql, values.map(v => ({ v }))), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('aggregates skip missing summands, count all matches, and apply LIMIT last', () => {
  const rows = [
    { ok: true, v: 4 }, { ok: true, v: -1.5 }, { ok: true, v: null }, { ok: true },
    { ok: false, v: 'invalid summand' },
  ];
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE ok = true', rows), [{ sum: 2.5 }]);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data WHERE ok = true LIMIT 1', rows), [{ count: 4 }]);
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE v = null', rows), [{ sum: 0 }]);
  assert.deepEqual(execute('SELECT SUM(v) FROM data WHERE ok = true LIMIT 0', rows), []);
  assert.deepEqual(execute('SELECT COUNT(*) FROM data LIMIT 0', rows), []);
  assert.throws(() => execute('SELECT SUM(v) FROM data LIMIT 0', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('rejects invalid input including invalid rows beyond LIMIT', () => {
  const cyclic = {};
  cyclic.self = cyclic;
  for (const rows of [
    null, {}, [null], [[]], [42], [new Date()], [{}, null], new Array(2),
    [{ v: undefined }], [{ v: NaN }], [{ v: Infinity }], [{ v: 1n }], [cyclic],
  ]) {
    assert.throws(() => execute('SELECT * FROM data LIMIT 1', rows), { code: 'QUERY_TYPE_ERROR' });
  }
});

test('execute propagates SQL parse errors', () => {
  assert.throws(() => execute('SELECT COUNT(*) FROM data ORDER BY id', []), { code: 'SQL_PARSE_ERROR' });
});

test('an accessor in the input array is rejected without calling it', () => {
  const rows = [{ id: 1 }];
  Object.defineProperty(rows, 1, { get: () => assert.fail('unexpected accessor call') });
  assert.throws(() => execute('SELECT id FROM data LIMIT 1', rows), { code: 'QUERY_TYPE_ERROR' });
});

test('execution reads array indices even when the array has no prototype', () => {
  const rows = Object.setPrototypeOf([{ id: 2 }, { id: 1 }], null);
  assert.deepEqual(execute('SELECT id FROM data ORDER BY id', rows), [{ id: 1 }, { id: 2 }]);
  assert.equal(rows[0].id, 2);
});
