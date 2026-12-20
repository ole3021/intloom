import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../src/parser.mjs';

test('inventory query preserves identifier case, quoted stock, and predicate order', () => {
  const query = `
    sElEcT Warehouse, SKU_2 FrOm data
    wHeRe stock >= '009' aNd _Note != 'vendor''s, east'
    OrDeR bY SKU_2 dEsC LiMiT 2;
  `;
  assert.deepEqual(parse(query), {
    select: [{ kind: 'column', name: 'Warehouse' }, { kind: 'column', name: 'SKU_2' }],
    table: 'data',
    where: [
      { column: 'stock', op: '>=', value: '009' },
      { column: '_Note', op: '!=', value: "vendor's, east" },
    ],
    orderBy: { column: 'SKU_2', direction: 'DESC' },
    limit: 2,
  });
});

test('star and aggregate queries have the exact public AST, including defaults', () => {
  assert.deepEqual(parse('SELECT*FROM data'), {
    select: [{ kind: 'star' }], table: 'data', where: [], orderBy: null, limit: null,
  });
  assert.deepEqual(parse('select Count ( * ) from data limit 0;'), {
    select: [{ kind: 'count' }], table: 'data', where: [], orderBy: null, limit: 0,
  });
  assert.deepEqual(parse('select sUm(Stock) from data where Active = tRuE'), {
    select: [{ kind: 'sum', name: 'Stock' }], table: 'data',
    where: [{ column: 'Active', op: '=', value: true }], orderBy: null, limit: null,
  });
});

test('each comparison operator accepts typed literals', () => {
  const predicates = "a=+7 AND b!=-2.5 AND c<.125 AND d>=NuLl AND e<=FaLsE AND f>' 007 '";
  assert.deepEqual(parse('SELECT * FROM data WHERE ' + predicates).where, [
    { column: 'a', op: '=', value: 7 },
    { column: 'b', op: '!=', value: -2.5 },
    { column: 'c', op: '<', value: 0.125 },
    { column: 'd', op: '>=', value: null },
    { column: 'e', op: '<=', value: false },
    { column: 'f', op: '>', value: ' 007 ' },
  ]);
});

test('string contents survive punctuation, whitespace and doubled apostrophes', () => {
  for (const value of ['', "'", "''", ' one\r\ntwo ', "a\\b'; OR flag = true; --"]) {
    const quoted = "'" + value.replaceAll("'", "''") + "'";
    assert.deepEqual(parse(`select note from data where note = ${quoted};`).where, [
      { column: 'note', op: '=', value },
    ]);
  }
});

test('aggregate names without parentheses are ordinary column identifiers', () => {
  assert.deepEqual(parse('select Count,sum from data order by Count'), {
    select: [{ kind: 'column', name: 'Count' }, { kind: 'column', name: 'sum' }],
    table: 'data', where: [], orderBy: { column: 'Count', direction: 'ASC' }, limit: null,
  });
  assert.deepEqual(parse('select * from data order by _ID asc').orderBy, {
    column: '_ID', direction: 'ASC',
  });
});

test('malformed projections, table names, and identifiers raise SQL_PARSE_ERROR', () => {
  for (const query of [
    '', 'select', 'select from data', 'select * data', 'select * from',
    'select a, from data', 'select a b from data', 'select *,a from data',
    'select count(*),a from data', 'select a,sum(a) from data',
    'select count(a) from data', 'select sum(*) from data', 'select sum() from data',
    'select sum(a from data', 'select avg(a) from data', 'select count(*) as n from data',
    'select a as b from data', 'select * from inventory', 'select * from Data',
    'select 9sku from data', 'select x.y from data', 'select café from data',
    'select "sku" from data', 'selection * from data', 'select*from_data',
  ]) {
    assert.throws(() => parse(query), { name: 'SyntaxError', code: 'SQL_PARSE_ERROR' }, query);
  }
});

test('malformed predicates, clause order, limits, and trailing input raise SQL_PARSE_ERROR', () => {
  for (const suffix of [
    'WHERE', 'WHERE x', 'WHERE x == 1', 'WHERE x <> 1', 'WHERE x !== 1',
    'WHERE x =', "WHERE x = 'unfinished", "WHERE x = 'escaped''",
    'WHERE x = "word"', 'WHERE x = y', 'WHERE x = Infinity', 'WHERE x = NaN',
    'WHERE x = 0x42', 'WHERE x = 1.2.3', 'WHERE x = ' + '9'.repeat(400),
    'WHERE x = true AND', 'WHERE x = 1 OR y = 2', 'WHERE (x = 1)',
    'ORDER sku', 'ORDER BY', 'ORDER BY x SIDEWAYS', 'ORDER BY x,y',
    'ORDER BY x WHERE y = 2', 'ORDER BY x DESC ASC', 'LIMIT',
    'LIMIT -1', 'LIMIT 2.0', 'LIMIT 2e0', "LIMIT '2'", 'LIMIT 1 ORDER BY x',
    'LIMIT 1 LIMIT 2', 'JOIN data', 'AS d', ';;', '; SELECT * FROM data',
    '; -- comment', '; @', 'WHERE x = (process.exit())',
  ]) {
    const query = 'SELECT * FROM data ' + suffix;
    assert.throws(() => parse(query), { code: 'SQL_PARSE_ERROR' }, query);
  }
  for (const aggregate of ['COUNT(*)', 'SUM(stock)']) {
    assert.throws(() => parse(`SELECT ${aggregate} FROM data WHERE x=1 ORDER BY x`), {
      code: 'SQL_PARSE_ERROR',
    });
  }
});

test('non-string input raises a typed error without coercion', () => {
  for (const input of [null, undefined, 1, [], { toString() { throw new Error('coerced'); } }]) {
    assert.throws(() => parse(input), { name: 'TypeError', code: 'QUERY_TYPE_ERROR' });
  }
});
