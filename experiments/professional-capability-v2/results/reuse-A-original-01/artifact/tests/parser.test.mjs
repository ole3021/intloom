import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../src/parser.mjs';

test('inventory query preserves identifier case and string cell text in the AST', () => {
  const ast = parse(`
    sElEcT _Sku2,stock FROM data
    wHeRe stock >= '0010' AnD note != '  buyer''s order  '
    OrDeR bY _Sku2 dEsC LiMiT 2 ;
  `);
  assert.deepEqual(ast, {
    select: [{ kind: 'column', name: '_Sku2' }, { kind: 'column', name: 'stock' }],
    table: 'data',
    where: [
      { column: 'stock', op: '>=', value: '0010' },
      { column: 'note', op: '!=', value: "  buyer's order  " },
    ],
    orderBy: { column: '_Sku2', direction: 'DESC' },
    limit: 2,
  });
});

test('star has empty predicates and null optional clauses', () => {
  assert.deepEqual(parse('SELECT*FROM data'), {
    select: [{ kind: 'star' }], table: 'data', where: [], orderBy: null, limit: null,
  });
});

test('aggregates have distinct shapes and accept WHERE and LIMIT', () => {
  assert.deepEqual(parse('Select CoUnt ( * ) from data where active = TrUe limit 0'), {
    select: [{ kind: 'count' }], table: 'data',
    where: [{ column: 'active', op: '=', value: true }], orderBy: null, limit: 0,
  });
  assert.deepEqual(parse('SELECT suM(Stock) FROM data;'), {
    select: [{ kind: 'sum', name: 'Stock' }], table: 'data',
    where: [], orderBy: null, limit: null,
  });
  assert.deepEqual(parse('SELECT count, Sum FROM data').select, [
    { kind: 'column', name: 'count' }, { kind: 'column', name: 'Sum' },
  ]);
});

test('order direction defaults to ASC and accepts explicit ASC', () => {
  for (const suffix of ['', ' aSc']) {
    assert.deepEqual(parse(`SELECT sku FROM data ORDER BY Warehouse${suffix}`).orderBy, {
      column: 'Warehouse', direction: 'ASC',
    });
  }
});

test('all comparison operators and literal types survive parsing', () => {
  for (const [op, literal, value] of [
    ['=', 'fAlSe', false],
    ['!=', 'nUlL', null],
    ['>=', '+10', 10],
    ['<', '-42', -42],
    ['<=', '-0.25', -0.25],
    ['>', '.75', 0.75],
    ['=', "''", ''],
    ['=', "''''", "'"],
    ['=', "'x; OR y = ''z''\r\nend'", "x; OR y = 'z'\r\nend"],
  ]) {
    assert.deepEqual(parse(`select * from data where x${op}${literal}`).where, [
      { column: 'x', op, value },
    ]);
  }
});

test('invalid statements fail with SQL_PARSE_ERROR', () => {
  for (const query of [
    '', 'select', 'SELECT FROM data', 'SELECT *', 'SELECT * FROM', 'SELECT * FROM other',
    'SELECT * FROM Data', 'SELECT * FROM data JOIN other', 'SELECT * FROM data AS d',
    'SELECT * FROM data; SELECT * FROM data', 'SELECT * FROM data ;;',
    'SELECTOR * FROM data', 'SELECT * FROM dataWHERE x=1', 'SELECT * FROM data -- comment',
    'SELECT x AS y FROM data', 'SELECT x, FROM data', 'SELECT 1abc FROM data',
    'SELECT café FROM data', 'SELECT "x" FROM data', 'SELECT data.x FROM data',
    'SELECT SUM(x), y FROM data', 'SELECT y, COUNT(*) FROM data', 'SELECT *, y FROM data',
    'SELECT AVG(x) FROM data', 'SELECT COUNT(x) FROM data', 'SELECT SUM(*) FROM data',
    'SELECT COUNT() FROM data', 'SELECT SUM(x,y) FROM data', 'SELECT SUM(x FROM data',
    'SELECT SUM(x) FROM data ORDER BY y', 'SELECT COUNT(*) FROM data ORDER BY x',
  ]) {
    assert.throws(() => parse(query), { code: 'SQL_PARSE_ERROR' }, query);
  }
});

test('malformed clauses and trailing tokens fail with SQL_PARSE_ERROR', () => {
  for (const clause of [
    'WHERE', 'WHERE x=', 'WHERE = 1', 'WHERE x == 3', 'WHERE x <> 3', 'WHERE x === 3',
    'WHERE x=y', 'WHERE x=Infinity', 'WHERE x=NaN', 'WHERE x=1e2', 'WHERE x=--1',
    `WHERE x=${'9'.repeat(310)}`, 'WHERE x=1.2.3', 'WHERE x=1 OR y=2', 'WHERE x=1 AND',
    'WHERE x="hello"', "WHERE x='unclosed", "WHERE x='unclosed''", 'WHERE x=process.exit()',
    'ORDER x', 'ORDER BY', 'ORDER BY y DESC ASC', 'ORDER BY y,z',
    'LIMIT', 'LIMIT -1', 'LIMIT 1.0', 'LIMIT 1 extra', 'LIMIT 2 WHERE x=3',
  ]) {
    assert.throws(() => parse(`SELECT * FROM data ${clause}`), { code: 'SQL_PARSE_ERROR' }, clause);
  }
});

test('query input must be a string', () => {
  for (const value of [null, undefined, 1, [], {}]) {
    assert.throws(() => parse(value), { name: 'TypeError', code: 'QUERY_TYPE_ERROR' });
  }
});
