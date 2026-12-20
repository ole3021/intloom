import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../src/parser.mjs';

test('inventory query preserves column case, literal text and clause order', () => {
  const query = `  sElEcT warehouse, Stock_2
    fRoM data WhErE stock >= '0010' aNd note != 'Bob''s, shelf A'
    OrDeR By Stock_2 dEsC LiMiT 2 ;  `;
  assert.deepEqual(parse(query), {
    select: [{ kind: 'column', name: 'warehouse' }, { kind: 'column', name: 'Stock_2' }],
    table: 'data',
    where: [
      { column: 'stock', op: '>=', value: '0010' },
      { column: 'note', op: '!=', value: "Bob's, shelf A" },
    ],
    orderBy: { column: 'Stock_2', direction: 'DESC' },
    limit: 2,
  });
});

test('projection alternatives have exact shapes and omitted clauses have defaults', () => {
  for (const [expression, select] of [
    ['*', [{ kind: 'star' }]],
    ['cOuNt ( * )', [{ kind: 'count' }]],
    ['SuM(_Value9)', [{ kind: 'sum', name: '_Value9' }]],
    ['sum, COUNT', [{ kind: 'column', name: 'sum' }, { kind: 'column', name: 'COUNT' }]],
  ]) {
    assert.deepEqual(parse(`SELECT ${expression} FROM data`), {
      select, table: 'data', where: [], orderBy: null, limit: null,
    });
  }
});

test('predicates recognize all six operators and preserve literal types', () => {
  const query = `SELECT*FROM data WHERE A=-12 AND b!=+4.50 AND c>.25
    AND d<=nULL AND e<tRuE AND f>=FaLsE`;
  assert.deepEqual(parse(query).where, [
    { column: 'A', op: '=', value: -12 },
    { column: 'b', op: '!=', value: 4.5 },
    { column: 'c', op: '>', value: 0.25 },
    { column: 'd', op: '<=', value: null },
    { column: 'e', op: '<', value: true },
    { column: 'f', op: '>=', value: false },
  ]);
});

test('strings preserve whitespace and operator-like text and decode doubled quotes', () => {
  assert.deepEqual(parse("SELECT sku FROM data WHERE note=' ''x''; AND,\r\ny ' AND sku=''").where, [
    { column: 'note', op: '=', value: " 'x'; AND,\r\ny " },
    { column: 'sku', op: '=', value: '' },
  ]);
  assert.equal(parse("SELECT * FROM data WHERE note=''''").where[0].value, "'");
});

test('both implicit and explicit ascending order work with zero limit', () => {
  for (const direction of ['', 'aSc']) {
    const query = parse(`SELECT sku FROM data ORDER BY stock ${direction} LIMIT 0`);
    assert.deepEqual(query.orderBy, { column: 'stock', direction: 'ASC' });
    assert.equal(query.limit, 0);
  }
});

test('filtered aggregates accept LIMIT', () => {
  assert.deepEqual(parse('SELECT COUNT(*) FROM data WHERE _ok=true LIMIT 1'), {
    select: [{ kind: 'count' }], table: 'data',
    where: [{ column: '_ok', op: '=', value: true }], orderBy: null, limit: 1,
  });
});

test('malformed or unsupported SQL raises a coded Error', () => {
  const invalid = [
    '', '  ', "SELECT 'sku' FROM data", 'SELECT inventory.sku FROM data',
    'SELECT 1sku FROM data', 'SELECT café FROM data', 'SELECT sku, FROM data',
    'SELECT sku AS s FROM data', 'SELECT * FROM stock', 'SELECT * FROM Data',
    'SELECT sku, COUNT(*) FROM data', 'SELECT SUM(stock), sku FROM data',
    'SELECT *, sku FROM data', 'SELECT COUNT(sku) FROM data', 'SELECT SUM(*) FROM data',
    'SELECT SUM() FROM data', 'SELECT COUNT(*) FROM data ORDER BY sku',
    'SELECT SUM(stock) FROM data WHERE stock > 2 ORDER BY stock',
    'SELECT * FROM data WHERE sku =', 'SELECT * FROM data WHERE stock == 5',
    'SELECT * FROM data WHERE sku = x', 'SELECT * FROM data WHERE sku="x"',
    "SELECT * FROM data WHERE note='unclosed", "SELECT * FROM data WHERE note='x''",
    'SELECT * FROM data WHERE stock = Infinity', 'SELECT * FROM data WHERE stock = NaN',
    `SELECT * FROM data WHERE stock = ${'9'.repeat(400)}`,
    'SELECT * FROM data WHERE stock = 0x10', 'SELECT * FROM data WHERE stock = 1e3',
    'SELECT * FROM data WHERE stock > 1 AND', 'SELECT * FROM data WHERE a=1 OR b=2',
    'SELECT * FROM data ORDER sku', 'SELECT * FROM data ORDER BY',
    'SELECT * FROM data ORDER BY sku, stock', 'SELECT * FROM data ORDER BY sku DESC ASC',
    'SELECT * FROM data LIMIT', 'SELECT * FROM data LIMIT -1', 'SELECT * FROM data LIMIT 1.0',
    'SELECT * FROM data LIMIT 2 ORDER BY sku', 'SELECT * FROM data JOIN data',
    'SELECT * FROM data;;',
    'SELECT * FROM data; SELECT * FROM data', 'SELECT * FROM data -- comment',
    'SELECT * FROM data @', 'SELECT * FROM data trailing',
  ];
  for (const sql of invalid) {
    assert.throws(() => parse(sql), (error) =>
      error instanceof Error && error.code === 'SQL_PARSE_ERROR' && error.message.length > 0, sql);
  }
});

test('non-string input raises a type error without coercion', () => {
  for (const query of [undefined, null, 42, { toString: () => 'SELECT * FROM data' }]) {
    assert.throws(() => parse(query), { code: 'QUERY_TYPE_ERROR' });
  }
});
