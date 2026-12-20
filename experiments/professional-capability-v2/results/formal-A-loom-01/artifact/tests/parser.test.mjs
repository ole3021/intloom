import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "../src/parser.mjs";

test("full query returns the public AST and preserves column spelling and order", () => {
  const sql = ` sElEcT _Title2, score FROM data
    wHeRe score>=-3.25 AnD _Title2 != 'Ada''s AND; OR'
    OrDeR BY score dEsC LiMiT 2 ;  `;
  assert.deepEqual(parse(sql), {
    select: [{ kind: "column", name: "_Title2" }, { kind: "column", name: "score" }],
    table: "data",
    where: [
      { column: "score", op: ">=", value: -3.25 },
      { column: "_Title2", op: "!=", value: "Ada's AND; OR" },
    ],
    orderBy: { column: "score", direction: "DESC" },
    limit: 2,
  });
});

test("star projection supplies defaults for every omitted clause", () => {
  assert.deepEqual(parse("\tSELECT*FROM data;\r\n"), {
    select: [{ kind: "star" }], table: "data", where: [], orderBy: null, limit: null,
  });
});

test("aggregate calls and similarly named bare columns parse independently", () => {
  assert.deepEqual(parse("select CoUnT ( * ) from data LIMIT 0"), {
    select: [{ kind: "count" }], table: "data", where: [], orderBy: null, limit: 0,
  });
  assert.deepEqual(parse("SELECT sUm(_Cost)FROM data WHERE live=tRuE"), {
    select: [{ kind: "sum", name: "_Cost" }], table: "data",
    where: [{ column: "live", op: "=", value: true }], orderBy: null, limit: null,
  });
  assert.deepEqual(parse("SELECT Sum,COUNT FROM data").select, [
    { kind: "column", name: "Sum" }, { kind: "column", name: "COUNT" },
  ]);
});

test("all comparison operators and literal types retain their SQL values", () => {
  const sql = `SELECT * FROM data WHERE a<+1 AND b<=.5 AND c>0.05 AND d>=-9
    AND e!=fAlSe AND f=NuLl AND g='' AND h='a''''b' AND i='first
second'`;
  assert.deepEqual(parse(sql).where, [
    { column: "a", op: "<", value: 1 },
    { column: "b", op: "<=", value: 0.5 },
    { column: "c", op: ">", value: 0.05 },
    { column: "d", op: ">=", value: -9 },
    { column: "e", op: "!=", value: false },
    { column: "f", op: "=", value: null },
    { column: "g", op: "=", value: "" },
    { column: "h", op: "=", value: "a''b" },
    { column: "i", op: "=", value: "first\nsecond" },
  ]);
});

test("ORDER BY defaults to ASC and accepts an explicit mixed-case direction", () => {
  for (const direction of ["", " aSc"]) {
    const ast = parse(`SELECT x FROM data ORDER BY _Key2${direction} LIMIT 001`);
    assert.deepEqual(ast.orderBy, { column: "_Key2", direction: "ASC" });
    assert.equal(ast.limit, 1);
  }
});

test("malformed SQL consistently raises SQL_PARSE_ERROR", () => {
  const invalid = [
    "", "SELECT", "SELECT FROM data", "SELECT *", "SELECT * FROM",
    "SELECTa FROM data", "SELECT 2nd FROM data", "SELECT café FROM data",
    "SELECT x, FROM data", "SELECT x y FROM data", "SELECT x AS y FROM data",
    "SELECT x.y FROM data", "SELECT *,y FROM data", "SELECT x,* FROM data",
    "SELECT SUM(x),y FROM data", "SELECT y,COUNT(*) FROM data",
    "SELECT SUM(x),SUM(y) FROM data", "SELECT COUNT(x) FROM data",
    "SELECT SUM(*) FROM data", "SELECT COUNT() FROM data", "SELECT SUM(x FROM data",
    "SELECT AVG(x) FROM data", "SELECT COUNT(*) FROM data ORDER BY y",
    "SELECT SUM(z) FROM data WHERE z>1 ORDER BY y LIMIT 1",
    "SELECT * FROM other", "SELECT * FROM Data", "SELECT * FROM dataJOIN other",
    ...[
      "WHERE", "WHERE a", "WHERE a=", "WHERE a == 2", "WHERE a <> 2",
      "WHERE a=2 AND", "WHERE a=2 OR b=3", "WHERE (a=1)", "WHERE a=b",
      "WHERE a=trueAND b=false", "WHERE a=1e3", "WHERE a=--2",
      "WHERE a=1.2.3", "WHERE a=NaN", "WHERE a=Infinity", "WHERE a=\"abc\"",
      "WHERE a='unterminated", "WHERE a='trailing escape''", "WHERE a='a' 'b'",
      `WHERE a=${"9".repeat(400)}`, "WHERE a=globalThis.x()",
      "ORDER x", "ORDER BY", "ORDER BY x DOWN", "ORDER BY x,y",
      "LIMIT", "LIMIT -1", "LIMIT 1.0", "LIMIT .2", "LIMIT 1e2", "LIMIT '2'",
      "LIMIT 1 WHERE a=2", "LIMIT 1 ORDER BY a", "LIMIT 1 LIMIT 2",
      "JOIN data", ";;", "; SELECT * FROM data", "; trailing", "-- comment",
    ].map(tail => `SELECT * FROM data ${tail}`),
  ];
  for (const sql of invalid) {
    assert.throws(() => parse(sql), { name: "SyntaxError", code: "SQL_PARSE_ERROR" }, sql);
  }
});

test("query arguments must be strings and are never coerced", () => {
  for (const value of [undefined, null, 12, {}, ["SELECT * FROM data"]]) {
    assert.throws(() => parse(value), { code: "QUERY_TYPE_ERROR" });
  }
});
