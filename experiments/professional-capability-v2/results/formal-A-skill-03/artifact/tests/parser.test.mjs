import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '../src/parser.mjs';

test('parses a complete statement and preserves identifier case and predicate order', () => {
  const query = `sElECt _id2, Title
    fRoM data wHeRe Score >= -3.75 aNd Title != 'O''Brien'
    oRdEr BY Score dEsC LiMit 2 ; `;
  assert.deepStrictEqual(parse(query), {
    select: [{ kind: 'column', name: '_id2' }, { kind: 'column', name: 'Title' }],
    table: 'data',
    where: [
      { column: 'Score', op: '>=', value: -3.75 },
      { column: 'Title', op: '!=', value: "O'Brien" },
    ],
    orderBy: { column: 'Score', direction: 'DESC' },
    limit: 2,
  });
});

test('returns the specified defaults and distinguishes aggregates from column names', () => {
  const defaults = { table: 'data', where: [], orderBy: null, limit: null };
  for (const [projection, select] of [
    ['*', [{ kind: 'star' }]],
    ['cOuNt ( * )', [{ kind: 'count' }]],
    ['suM(Amount)', [{ kind: 'sum', name: 'Amount' }]],
    ['sum, COUNT', [{ kind: 'column', name: 'sum' }, { kind: 'column', name: 'COUNT' }]],
  ]) {
    assert.deepStrictEqual(parse(`SELECT ${projection} FROM data`), { select, ...defaults });
  }
});

test('recognizes each comparison and the supported literal types', () => {
  const query = `SELECT*FROM data WHERE a=TrUe AND b!=FALSE AND c>nUlL
    AND d>=+12 AND e<0.125 AND f<=-4 AND g=''`;
  assert.deepStrictEqual(parse(query).where, [
    { column: 'a', op: '=', value: true },
    { column: 'b', op: '!=', value: false },
    { column: 'c', op: '>', value: null },
    { column: 'd', op: '>=', value: 12 },
    { column: 'e', op: '<', value: 0.125 },
    { column: 'f', op: '<=', value: -4 },
    { column: 'g', op: '=', value: '' },
  ]);
});

test('keeps punctuation, whitespace, backslashes, and doubled quotes inside strings', () => {
  const query = "SELECT * FROM data WHERE s='''\\path; ''AND''\n雪''' ;";
  assert.equal(parse(query).where[0].value, "'\\path; 'AND'\n雪'");
});

test('normalizes order direction and accepts zero as an aggregate limit', () => {
  for (const suffix of ['', ' aSc']) {
    assert.deepStrictEqual(parse(`SELECT x FROM data ORDER BY X${suffix}`).orderBy, {
      column: 'X', direction: 'ASC',
    });
  }
  assert.deepStrictEqual(parse('SELECT COUNT(*) FROM data WHERE x>0 LIMIT 0'), {
    select: [{ kind: 'count' }], table: 'data',
    where: [{ column: 'x', op: '>', value: 0 }], orderBy: null, limit: 0,
  });
});

test('rejects malformed statements with a coded parse error', () => {
  const invalid = [
    '', ' ', ';', 'SELECT *', 'SELECT FROM data', 'SELECT x, FROM data',
    'SELECT 9abc FROM data', 'SELECT café FROM data', 'SELECT a.b FROM data',
    'SELECTED * FROM data', 'SELECT * FROM dataset', 'SELECT * FROM DATA',
    'SELECT *, x FROM data', 'SELECT x, * FROM data', 'SELECT x AS y FROM data',
    'SELECT AVG(x) FROM data', 'SELECT COUNT(x) FROM data', 'SELECT SUM(*) FROM data',
    'SELECT SUM() FROM data', 'SELECT SUM(x,y) FROM data', 'SELECT COUNT(* FROM data',
    'SELECT COUNT(*), x FROM data', 'SELECT x, SUM(y) FROM data',
    'SELECT SUM(x) FROM data ORDER BY x', 'SELECT COUNT(*) FROM data ORDER BY y',
    ...[
      'WHERE', 'WHERE x', 'WHERE x=1 AND', 'WHERE x=1 OR x=2', 'WHERE (x=2)',
      'WHERE x == 1', 'WHERE x <> 1', 'WHERE x = y', 'WHERE x = "foo"',
      "WHERE x='unclosed", "WHERE x='dangling''", "WHERE x='two' 'strings'",
      'WHERE x=NaN', 'WHERE x=Infinity', 'WHERE x=1e2', 'WHERE x=1.2.3',
      'WHERE x=--3', 'WHERE x=+', 'WHERE x=3+4', 'WHERE x=process.exit()',
      `WHERE x=${'9'.repeat(310)}`, 'WHERE x=trueish',
      'ORDER x', 'ORDER BY', 'ORDER BY x descending', 'ORDER BY x, y',
      'ORDER BY x WHERE y=1', 'LIMIT', 'LIMIT -1', 'LIMIT 3.0', 'LIMIT 2e3',
      'LIMIT 1 ORDER BY x', 'LIMIT 1 LIMIT 2', 'JOIN data', 'd', ';;',
      '; SELECT * FROM data', ';#', '-- trailing comment',
    ].map((tail) => `SELECT * FROM data ${tail}`),
  ];

  for (const query of invalid) {
    assert.throws(() => parse(query), (error) =>
      error instanceof Error && error.code === 'SQL_PARSE_ERROR' && error.message.length > 0,
    JSON.stringify(query));
  }
});

test('rejects non-string input without coercion', () => {
  for (const input of [null, undefined, 1, {}, ['SELECT * FROM data']]) {
    assert.throws(() => parse(input), { code: 'QUERY_TYPE_ERROR' });
  }
});
