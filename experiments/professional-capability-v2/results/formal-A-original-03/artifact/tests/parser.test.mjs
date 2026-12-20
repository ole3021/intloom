import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "../src/parser.mjs";

test("parses a full query, normalizing keywords and preserving column names", () => {
  const query = `  SeLeCt Title,_Score2
    FrOm data WhErE _Score2>=-3.25 AND Title != 'O''Brien; AND'
    oRdEr by _Score2 deSc LiMiT 12;  `;
  assert.deepEqual(parse(query), {
    select: [{ kind: "column", name: "Title" }, { kind: "column", name: "_Score2" }],
    table: "data",
    where: [
      { column: "_Score2", op: ">=", value: -3.25 },
      { column: "Title", op: "!=", value: "O'Brien; AND" },
    ],
    orderBy: { column: "_Score2", direction: "DESC" },
    limit: 12,
  });
});

test("returns the exact AST for star and aggregate projections", () => {
  const defaults = { table: "data", where: [], orderBy: null, limit: null };
  assert.deepEqual(parse("SELECT*FROM data"), { ...defaults, select: [{ kind: "star" }] });
  assert.deepEqual(parse("SELECT cOuNt ( * ) FROM data LIMIT 0"), {
    ...defaults, select: [{ kind: "count" }], limit: 0,
  });
  assert.deepEqual(parse("SELECT SuM(Total) FROM data WHERE Total > 0"), {
    ...defaults, select: [{ kind: "sum", name: "Total" }],
    where: [{ column: "Total", op: ">", value: 0 }],
  });
});

test("reads operators and primitive literals without changing quoted text", () => {
  const query = `SELECT*FROM data WHERE a=tRuE AND b!=FALSE AND c>nULl
    AND d<=+42 AND e<-.125 AND f>=0.75 AND g='''' AND h='' AND i='line
two'`;
  assert.deepEqual(parse(query).where, [
    { column: "a", op: "=", value: true },
    { column: "b", op: "!=", value: false },
    { column: "c", op: ">", value: null },
    { column: "d", op: "<=", value: 42 },
    { column: "e", op: "<", value: -0.125 },
    { column: "f", op: ">=", value: 0.75 },
    { column: "g", op: "=", value: "'" },
    { column: "h", op: "=", value: "" },
    { column: "i", op: "=", value: "line\ntwo" },
  ]);
});

test("a long quoted literal parses or reports an unterminated string at its opening quote", () => {
  const prefix = "SELECT * FROM data WHERE note = ";
  const body = "x".repeat(12 * 1024 * 1024);
  const sql = prefix + "'" + body + "''s";
  assert.equal(parse(sql + "'").where[0].value, body + "'s");
  assert.throws(() => parse(sql), {
    code: "SQL_PARSE_ERROR", message: `Unterminated string at offset ${prefix.length}`,
  });
});

test("resolves aggregate names in context and defaults order direction to ASC", () => {
  const ast = parse("SELECT Count, Sum, ORDER_ID FROM data ORDER BY Sum");
  assert.deepEqual(ast.select, ["Count", "Sum", "ORDER_ID"].map(name => ({ kind: "column", name })));
  assert.deepEqual(ast.orderBy, { column: "Sum", direction: "ASC" });
  assert.deepEqual(parse("SELECT * FROM data ORDER BY Sum asc").orderBy, ast.orderBy);
});

test("rejects invalid statements with SQL_PARSE_ERROR", () => {
  const invalid = [
    "", "SELECT", "SELECT FROM data", "SELECT a, FROM data", "SELECT *",
    "SELECTa FROM data", "SELECT a FROMdata", "SELECT a FROM other", "SELECT a FROM DATA",
    "SELECT naïve FROM data", "SELECT 1a FROM data", "SELECT a.b FROM data",
    "SELECT a AS b FROM data", "SELECT a FROM data d", "SELECT *,a FROM data",
    "SELECT COUNT(a) FROM data", "SELECT SUM(*) FROM data", "SELECT SUM() FROM data",
    "SELECT COUNT(*) , a FROM data", "SELECT a, SUM(b) FROM data",
    "SELECT COUNT(*) FROM data ORDER BY a", "SELECT SUM(a) FROM data ORDER BY a",
    "SELECT * FROM data WHERE", "SELECT * FROM data WHERE a=", "SELECT * FROM data WHERE a==1",
    "SELECT * FROM data WHERE a<>1", "SELECT * FROM data WHERE a=1 AND",
    "SELECT * FROM data WHERE a=1 OR b=2", "SELECT * FROM data WHERE (a=1)",
    "SELECT * FROM data WHERE a='open", "SELECT * FROM data WHERE a='no close''",
    'SELECT * FROM data WHERE a="abc"', "SELECT * FROM data WHERE a=TRUEish",
    "SELECT * FROM data WHERE a=2.3.4", "SELECT * FROM data WHERE a=1e3",
    "SELECT * FROM data WHERE a=Infinity", "SELECT * FROM data WHERE a=process.exit()",
    `SELECT * FROM data WHERE a=${"9".repeat(400)}`,
    "SELECT * FROM data ORDER a", "SELECT * FROM data ORDER BY a DESCENDING",
    "SELECT * FROM data ORDER BY a,b", "SELECT * FROM data LIMIT",
    "SELECT * FROM data LIMIT -1", "SELECT * FROM data LIMIT 1.0", "SELECT * FROM data LIMIT '2'",
    "SELECT * FROM data LIMIT 1 WHERE a=1", "SELECT * FROM data JOIN data",
    "SELECT * FROM data;;", "SELECT * FROM data; SELECT * FROM data", "SELECT * FROM data @",
  ];
  for (const query of invalid) {
    assert.throws(() => parse(query), { name: "SyntaxError", code: "SQL_PARSE_ERROR" }, query);
  }
});

test("rejects non-string inputs without coercing them", () => {
  for (const value of [undefined, null, 0, {}, ["SELECT * FROM data"]]) {
    assert.throws(() => parse(value), { code: "QUERY_TYPE_ERROR" });
  }
});
