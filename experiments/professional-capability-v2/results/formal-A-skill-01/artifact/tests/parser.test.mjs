import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../src/parser.mjs';

test('parses a complete query, preserving identifier case and projection order', () => {
  const sql = ` sEleCt Title, _score2
    FrOm data WhErE _score2 >= +3.25 aNd Title != 'O''Brien'
    orDer bY _score2 dEsC LiMit 2 ;  `;
  assert.deepEqual(parse(sql), {
    select: [{ kind: 'column', name: 'Title' }, { kind: 'column', name: '_score2' }],
    table: 'data',
    where: [
      { column: '_score2', op: '>=', value: 3.25 },
      { column: 'Title', op: '!=', value: "O'Brien" },
    ],
    orderBy: { column: '_score2', direction: 'DESC' },
    limit: 2,
  });
});

test('reports the exact defaults and recognizes each standalone aggregate', () => {
  const defaults = { table: 'data', where: [], orderBy: null, limit: null };
  assert.deepEqual(parse('SELECT*FROM data'), { ...defaults, select: [{ kind: 'star' }] });
  assert.deepEqual(parse('SELECT cOuNt ( * ) FROM data limit 0'), {
    ...defaults, select: [{ kind: 'count' }], limit: 0,
  });
  assert.deepEqual(parse('SELECT sUm(Score) FROM data WHERE Score > -2'), {
    ...defaults, select: [{ kind: 'sum', name: 'Score' }],
    where: [{ column: 'Score', op: '>', value: -2 }],
  });
});

test('reads bare function names as columns and defaults the order direction to ASC', () => {
  const sql = 'SELECT count,Sum FROM data ORDER BY count';
  const expected = {
    select: [{ kind: 'column', name: 'count' }, { kind: 'column', name: 'Sum' }],
    table: 'data', where: [], orderBy: { column: 'count', direction: 'ASC' }, limit: null,
  };
  assert.deepEqual(parse(sql), expected);
  assert.deepEqual(parse(sql + ' aSc;'), expected);
});

test('decodes literal types and all six comparisons', () => {
  const sql = `SELECT * FROM data WHERE a=TrUe AND b!=FALSE AND c=nUlL
      AND d<-.5 AND e<=+25 AND f>0.75 AND g>=-10`;
  assert.deepEqual(parse(sql).where, [
    { column: 'a', op: '=', value: true },
    { column: 'b', op: '!=', value: false },
    { column: 'c', op: '=', value: null },
    { column: 'd', op: '<', value: -0.5 },
    { column: 'e', op: '<=', value: 25 },
    { column: 'f', op: '>', value: 0.75 },
    { column: 'g', op: '>=', value: -10 },
  ]);
});

test('keeps SQL punctuation, newlines and doubled quotes inside strings', () => {
  const sql = `SELECT * FROM data WHERE a='' AND b=''''
    AND c='x''; OR 1=1
FROM data; ''end'''`;
  assert.deepEqual(parse(sql).where.map(predicate => predicate.value), [
    '', "'", "x'; OR 1=1\nFROM data; 'end'",
  ]);
});

const invalidGroups = {
  'projections and tables': [
    '', 'SELECT FROM data', 'SELECT x, FROM data', 'SELECT x AS alias FROM data',
    'SELECT *,x FROM data', 'SELECT x,* FROM data', 'SELECT COUNT(x) FROM data',
    'SELECT COUNT() FROM data', 'SELECT SUM(*) FROM data', 'SELECT SUM(a,b) FROM data',
    'SELECT AVG(x) FROM data', 'SELECT SUM(x FROM data', 'SELECT (x) FROM data',
    'SELECT x,SUM(y) FROM data', 'SELECT COUNT(*),x FROM data',
    'SELECT COUNT(*),SUM(x) FROM data', 'SELECT data.x FROM data',
    'SELECT 2x FROM data', 'SELECT café FROM data', 'SELECT * FROM DATA',
    'SELECT * FROM other', 'SELECT * FROM data d', 'SELECT * FROM data JOIN other',
  ],
  'predicates and literals': [
    'WHERE', 'WHERE x', 'WHERE x =', 'WHERE x == 4', 'WHERE x <> 4',
    'WHERE x > = 5', 'WHERE x = (1)', 'WHERE x = 1 AND', 'WHERE x=1 OR y=2',
    'WHERE x=1 WHERE y=2', 'WHERE x = NaN', 'WHERE x = Infinity',
    'WHERE x = 0xff', 'WHERE x = 1e3', 'WHERE x = 1.2.3', 'WHERE x = + 2',
    'WHERE x = bare', 'WHERE x = "hello"', "WHERE x = 'abc", "WHERE x = 'abc''",
    "WHERE x = 'a' 'b'", 'WHERE x = data.value', 'WHERE x = process.exit()',
    'WHERE x = ' + '9'.repeat(400),
  ].map(clause => 'SELECT * FROM data ' + clause),
  'ordering, limits and trailing tokens': [
    'SELECT COUNT(*) FROM data ORDER BY count', 'SELECT SUM(x) FROM data ORDER BY x',
    'SELECT * FROM data ORDER x', 'SELECT * FROM data ORDER BY',
    'SELECT * FROM data ORDER BY x DOWN', 'SELECT * FROM data ORDER BY x ASC DESC',
    'SELECT * FROM data ORDER BY x,y', 'SELECT * FROM data LIMIT 2 ORDER BY x',
    'SELECT * FROM data ORDER BY x WHERE x=1', 'SELECT * FROM data LIMIT',
    'SELECT * FROM data LIMIT -1', 'SELECT * FROM data LIMIT 1.0',
    'SELECT * FROM data LIMIT .25', "SELECT * FROM data LIMIT '2'",
    'SELECT * FROM data LIMIT 1 LIMIT 2', 'SELECT * FROM data ;;',
    'SELECT * FROM data; SELECT * FROM data', 'SELECT * FROM data; @',
  ],
};

for (const [group, queries] of Object.entries(invalidGroups)) {
  test(`rejects invalid ${group} with SQL_PARSE_ERROR`, () => {
    for (const query of queries) {
      assert.throws(() => parse(query), { name: 'SyntaxError', code: 'SQL_PARSE_ERROR' }, query);
    }
  });
}

test('rejects invalid query input types without coercion', () => {
  for (const value of [null, undefined, 42, [], { toString() { throw new Error('coercion'); } }]) {
    assert.throws(() => parse(value), { code: 'QUERY_TYPE_ERROR' });
  }
});
