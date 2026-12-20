import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../src/parser.mjs';

test('a complete statement preserves identifiers and normalizes keywords', () => {
  const query = `sElEcT _id2,Title
    fRoM data WhErE Score>=-3.25 AnD Title!='O''Brien; AND'
    oRdEr BY Score dEsC LiMiT 02 ; `;
  assert.deepEqual(parse(query), {
    select: [{ kind: 'column', name: '_id2' }, { kind: 'column', name: 'Title' }],
    table: 'data',
    where: [
      { column: 'Score', op: '>=', value: -3.25 },
      { column: 'Title', op: '!=', value: "O'Brien; AND" },
    ],
    orderBy: { column: 'Score', direction: 'DESC' },
    limit: 2,
  });
});

test('star and aggregates have exact projections and explicit defaults', () => {
  const defaults = { table: 'data', where: [], orderBy: null, limit: null };
  assert.deepEqual(parse('SELECT * FROM data'), { select: [{ kind: 'star' }], ...defaults });
  assert.deepEqual(parse('select cOuNt ( * ) from data;'), { select: [{ kind: 'count' }], ...defaults });
  assert.deepEqual(parse('select suM(_Score) from data where Ok=tRuE limit 0'), {
    ...defaults,
    select: [{ kind: 'sum', name: '_Score' }],
    where: [{ column: 'Ok', op: '=', value: true }],
    limit: 0,
  });
});

test('identifiers with keyword prefixes and bare aggregate names are columns', () => {
  const names = ['COUNT', 'sum', 'from2', 'OrderBy', 'limit_', '__proto__'];
  assert.deepEqual(parse(`select ${names.join(',')} from data`).select,
    names.map(name => ({ kind: 'column', name })));
});

test('both omitted and explicit ascending directions produce ASC', () => {
  for (const suffix of ['', ' aSc']) {
    assert.deepEqual(parse(`select x from data order by _Rank${suffix} limit 0`).orderBy,
      { column: '_Rank', direction: 'ASC' });
  }
});

test('comparison operators and literals retain their values and order', () => {
  const predicates = [
    ['=', "''''", "'"],
    ['!=', "''", ''],
    ['<=', 'NuLl', null],
    ['<', '-12', -12],
    ['>=', '+.5', 0.5],
    ['>', '+17', 17],
    ['=', 'FaLsE', false],
    ['=', "'one\ntwo'", 'one\ntwo'],
  ];
  const sql = predicates.map(([op, source]) => `x${op}${source}`).join(' AND ');
  assert.deepEqual(parse(`SELECT x FROM data WHERE ${sql}`).where,
    predicates.map(([op, , value]) => ({ column: 'x', op, value })));
});

function assertParseError(query) {
  assert.throws(() => parse(query), { name: 'Error', code: 'SQL_PARSE_ERROR' }, query);
}

test('rejects mixed and malformed projections, wrong tables and aggregate ordering', () => {
  for (const projection of ['*, x', 'x, *', 'COUNT(*), x', 'x, SUM(x)', 'COUNT(x)',
    'SUM(*)', 'SUM(x,y)', 'AVG(x)', 'SUM(', 'x AS name', 'foo.bar', '1st', 'x,']) {
    assertParseError(`SELECT ${projection} FROM data`);
  }
  for (const table of ['DATA', 'datum', '"data"', 'data d', 'data JOIN data']) {
    assertParseError(`SELECT * FROM ${table}`);
  }
  for (const select of ['COUNT(*)', 'SUM(x)']) {
    assertParseError(`SELECT ${select} FROM data WHERE x>0 ORDER BY x LIMIT 0`);
  }
});

test('rejects incomplete statements, extra clauses and trailing input', () => {
  for (const query of ['', ' \t ', 'SELECT', 'SELECT x', 'SELECT FROM data', 'SELECT * FROM',
    'SELECTa FROM data', 'SELECT café FROM data']) {
    assertParseError(query);
  }
  for (const suffix of [' WHERE', ' WHERE x=1 AND', ' WHERE x=1 OR y=2',
    ' ORDER x', ' ORDER BY', ' ORDER BY a,b', ' ORDER BY a ASC DESC',
    ' LIMIT 1 ORDER BY x', ' WHERE x=1 WHERE x=2', ' LIMIT 1 LIMIT 2',
    ';;', ';SELECT * FROM data', ' -- comment', ' /* comment */', '\u0000']) {
    assertParseError(`SELECT * FROM data${suffix}`);
  }
});

test('literals and limits must satisfy the full token grammar', () => {
  for (const condition of ['x==1', 'x<>1', 'x!1', 'x=bare', 'x="word"', "x='open",
    "x='open''", 'x=0x10', 'x=1e3', 'x=1.2.3', 'x=Infinity', 'x=NaN',
    'x=- 1', 'x=trueish', 'x=null()', 'x=' + '9'.repeat(400)]) {
    assertParseError(`SELECT * FROM data WHERE ${condition}`);
  }
  for (const limit of ['', '-1', '-0', '1.0', '.1', '2e3', "'2'", 'NaN', '9'.repeat(400)]) {
    assertParseError(`SELECT * FROM data LIMIT ${limit}`);
  }
});

test('non-string inputs raise a type error without coercion', () => {
  for (const value of [undefined, null, 4, [], { toString() { throw new Error('unexpected coercion'); } }]) {
    assert.throws(() => parse(value), { name: 'TypeError', code: 'QUERY_TYPE_ERROR' });
  }
});
