import assert from 'node:assert/strict'
import test from 'node:test'
import { parse } from '../src/parser.mjs'

test('parses every clause while preserving identifiers and quoted text', () => {
  const sql = `
    SeLeCt _Title2,Score FROM data
    wHeRe Score>=+3.25 AND Author = 'O''Brien; AND Co.'
    OrDeR BY Score dEsC LIMIT 2 ;
  `
  assert.deepEqual(parse(sql), {
    select: [{ kind: 'column', name: '_Title2' }, { kind: 'column', name: 'Score' }],
    table: 'data',
    where: [
      { column: 'Score', op: '>=', value: 3.25 },
      { column: 'Author', op: '=', value: "O'Brien; AND Co." },
    ],
    orderBy: { column: 'Score', direction: 'DESC' },
    limit: 2,
  })
})

test('returns exact projection and default fields', () => {
  for (const [expression, select] of [
    ['*', [{ kind: 'star' }]],
    ['cOuNt ( * )', [{ kind: 'count' }]],
    ['sUm(_x0)', [{ kind: 'sum', name: '_x0' }]],
    ['count, SUM', [{ kind: 'column', name: 'count' }, { kind: 'column', name: 'SUM' }]],
  ]) {
    assert.deepEqual(parse(`select ${expression} from data`), {
      select, table: 'data', where: [], orderBy: null, limit: null,
    })
  }
})

test('parses every comparison operator and literal type', () => {
  const sql = "select*from data where a!=FaLsE and b<tRuE and c<=NULL and d> -7 and e=0 and f>=-0.25"
  assert.deepEqual(parse(sql).where, [
    { column: 'a', op: '!=', value: false },
    { column: 'b', op: '<', value: true },
    { column: 'c', op: '<=', value: null },
    { column: 'd', op: '>', value: -7 },
    { column: 'e', op: '=', value: 0 },
    { column: 'f', op: '>=', value: -0.25 },
  ])
})

test('decodes empty strings, doubled apostrophes, newlines and literal backslashes', () => {
  for (const [sqlLiteral, value] of [
    ["''", ''],
    ["''''", "'"],
    ["'x''''y'", "x''y"],
    ["'line\n二\\x'", 'line\n二\\x'],
  ]) {
    assert.deepEqual(parse(`select * from data where s=${sqlLiteral}`).where, [
      { column: 's', op: '=', value },
    ])
  }
})

test('defaults the sort direction to ASC and accepts zero limits on aggregates', () => {
  for (const direction of ['', ' aSc']) {
    assert.deepEqual(parse(`select title from data order by Unselected${direction};`).orderBy, {
      column: 'Unselected', direction: 'ASC',
    })
  }
  assert.deepEqual(parse('SELECT SUM(x) FROM data WHERE ok=TRUE LIMIT 0'), {
    select: [{ kind: 'sum', name: 'x' }], table: 'data',
    where: [{ column: 'ok', op: '=', value: true }], orderBy: null, limit: 0,
  })
})

test('rejects malformed projections, table references, predicates, and trailing syntax', () => {
  const invalidQueries = [
    '', 'SELECT', 'select from data', 'select a, from data', 'select *,a from data',
    'select x, sum(y) from data', 'select count(*),x from data', 'select a as b from data',
    'select sum(*) from data', 'select count(x) from data', 'select avg(x) from data',
    'select sum(x from data', 'select count(*) from data order by x',
    'select sum(x) from data where x>0 order by x', 'select * from other',
    'select * from Data', 'select * from data join other', 'select 2x from data',
    'select café from data', 'select * from data.x', 'select * from data;;',
    'select * from data; select * from data', 'select * from data -- comment',
    ...[
      'x<>1', 'x==1', 'x=>3', 'x=1 or y=0', 'x=1 and', 'x=x', 'x=(1)',
      "x='unfinished", "x='ends with escape''", 'x="quoted"', 'x=1e10',
      'x=NaN', 'x=Infinity', 'x=0x20', 'x=1.2.3', 'x=trueish', 'x=globalThis.process',
      `x=${'9'.repeat(400)}`,
    ].map(predicate => `select * from data where ${predicate}`),
    ...['-1', '1.5', '2.0', '.5', 'NaN', "'1'", '', '3 extra', '9'.repeat(400)]
      .map(limit => `select * from data limit ${limit}`),
    'select * from data order x', 'select * from data order by x desc asc',
    'select * from data order by a,b', 'select * from data limit 2 where x=1',
  ]
  for (const sql of invalidQueries) {
    assert.throws(() => parse(sql), { name: 'SyntaxError', code: 'SQL_PARSE_ERROR' }, sql)
  }
})

test('reports a type error for non-string input without coercing it', () => {
  for (const value of [null, undefined, 1, [], { toString() { throw new Error('coerced') } }]) {
    assert.throws(() => parse(value), { code: 'QUERY_TYPE_ERROR' })
  }
})
