import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../src/parser.mjs';

test('parses a full statement and preserves column spelling and predicate order', () => {
  const query = `
    sElEcT Title, _score2 FrOm data
    WhErE _score2>=+3.25 aNd Title != 'O''Brien; AND Jones'
    oRdEr By _score2 dEsC LiMiT 02 ;
  `;
  assert.deepEqual(parse(query), {
    select: [{ kind: 'column', name: 'Title' }, { kind: 'column', name: '_score2' }],
    table: 'data',
    where: [
      { column: '_score2', op: '>=', value: 3.25 },
      { column: 'Title', op: '!=', value: "O'Brien; AND Jones" },
    ],
    orderBy: { column: '_score2', direction: 'DESC' },
    limit: 2,
  });
});

test('returns the exact shapes for star, count, and sum', () => {
  const defaults = { table: 'data', where: [], orderBy: null, limit: null };
  assert.deepEqual(parse('select*from data'), { ...defaults, select: [{ kind: 'star' }] });
  assert.deepEqual(parse('SELECT CoUnT ( * ) FROM data;'), {
    ...defaults, select: [{ kind: 'count' }],
  });
  assert.deepEqual(parse('select sUm(Amount) from data where ok=TrUe limit 0'), {
    ...defaults,
    select: [{ kind: 'sum', name: 'Amount' }],
    where: [{ column: 'ok', op: '=', value: true }],
    limit: 0,
  });
});

test('parses comparison operators and primitive literals', () => {
  for (const [op, sql, expected] of [
    ['=', "''", ''],
    ['!=', "''''", "'"],
    ['=', "'one''two''three'", "one'two'three"],
    ['>', '-12', -12],
    ['>=', '+42', 42],
    ['<', '-.75', -0.75],
    ['<=', '0.00', 0],
    ['=', 'FaLsE', false],
    ['!=', 'nUlL', null],
  ]) {
    const { where } = parse(`select * from data where v${op}${sql}`);
    assert.deepEqual(where, [{ column: 'v', op, value: expected }]);
  }
});

test('parses identifiers in context and defaults the sort direction to ASC', () => {
  const { select, orderBy } = parse('select sum,Count,select2,_ from data order by Count');
  assert.deepEqual(select, ['sum', 'Count', 'select2', '_'].map(name => ({ kind: 'column', name })));
  assert.deepEqual(orderBy, { column: 'Count', direction: 'ASC' });
  assert.deepEqual(parse('select * from data order by X aSc').orderBy, { column: 'X', direction: 'ASC' });
});

function assertInvalid(query) {
  assert.throws(
    () => parse(query),
    error => error instanceof Error && error.code === 'SQL_PARSE_ERROR' && Boolean(error.message),
    JSON.stringify(query),
  );
}

test('rejects malformed statements, unsupported syntax, and extra tokens', () => {
  for (const query of [
    '', '   ', 'select from data', 'select Title, from data',
    'select 1abc from data', 'select naïve from data', 'select a.b from data',
    'select "quoted" from data', 'select a as b from data', 'select a b from data',
    'select * from other', 'select * from Data', 'select * from data join other',
    'select * from data where a=1 or b=2', 'select * from data where a=1 and',
    'select * from data where a==2', 'select * from data where a<>2',
    'select * from data order x', 'select * from data order by x sideways',
    'select * from data order by x,y', 'select * from data limit 1 where x=0',
    'select * from data;;', 'select * from data; select * from data',
    'select * from data --comment', 'select * from data/*comment*/',
  ]) assertInvalid(query);
});

test('rejects invalid aggregate arguments, mixed projections, and aggregate sorting', () => {
  for (const projection of [
    'count(x)', 'count()', 'sum(*)', 'sum(x,y)', 'sum((x))', 'avg(x)',
    'count(*),x', 'x,count(*)', 'sum(x),count(*)', '*,x', 'x,*',
  ]) assertInvalid(`select ${projection} from data`);
  for (const aggregate of ['count(*)', 'sum(x)']) {
    assertInvalid(`select ${aggregate} from data where x>=1 order by x`);
  }
});

test('rejects invalid literals and limits', () => {
  for (const value of [
    '', "'open", "'escaped but still open''", '"double"', 'another_column',
    'nullish', 'true1', 'Infinity', 'NaN', '0x10', '1e3', '1.2.3',
    '--2', '+ 2', '9'.repeat(400), '1+1', 'process.exit()',
  ]) assertInvalid(`select * from data where x = ${value}`);
  for (const limit of ['', '-1', '1.0', '.2', '1e2', "'2'", 'null', '9'.repeat(400)]) {
    assertInvalid(`select * from data limit ${limit}`);
  }
});

test('reports a type error for a non-string query', () => {
  for (const query of [undefined, null, 1, {}, ['select * from data']]) {
    assert.throws(() => parse(query), { code: 'QUERY_TYPE_ERROR' });
  }
});
