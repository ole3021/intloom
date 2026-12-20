import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "../src/parser.mjs";

test("parses a full query and preserves column names and string contents", () => {
  const query = `
    sElEcT Title, _id2 FrOm data
    WhErE score >= -3.25 aNd Author='O''Brien; AND Jane'
    OrDeR   bY _id2 dEsC
    LiMiT 2 ;
  `;
  assert.deepEqual(parse(query), {
    select: [{ kind: "column", name: "Title" }, { kind: "column", name: "_id2" }],
    table: "data",
    where: [
      { column: "score", op: ">=", value: -3.25 },
      { column: "Author", op: "=", value: "O'Brien; AND Jane" },
    ],
    orderBy: { column: "_id2", direction: "DESC" },
    limit: 2,
  });
});

test("returns all defaults for SELECT * and accepts adjacent punctuation", () => {
  assert.deepEqual(parse("SELECT*FROM data;"), {
    select: [{ kind: "star" }],
    table: "data",
    where: [],
    orderBy: null,
    limit: null,
  });
});

test("parses both aggregate forms with optional filtering and limit", () => {
  assert.deepEqual(parse("select cOuNt ( * ) from data where active = tRue limit 0"), {
    select: [{ kind: "count" }],
    table: "data",
    where: [{ column: "active", op: "=", value: true }],
    orderBy: null,
    limit: 0,
  });
  assert.deepEqual(parse("select SuM(Net_2) from data"), {
    select: [{ kind: "sum", name: "Net_2" }],
    table: "data",
    where: [],
    orderBy: null,
    limit: null,
  });
});

test("matches whole identifiers and distinguishes column names from function calls", () => {
  assert.deepEqual(parse("select SUM, Count, FROM_date, __proto__ from data").select, [
    { kind: "column", name: "SUM" },
    { kind: "column", name: "Count" },
    { kind: "column", name: "FROM_date" },
    { kind: "column", name: "__proto__" },
  ]);
});

test("parses each comparison and literal kind", () => {
  const cases = [
    ["=", "nUlL", null], ["!=", "FaLsE", false],
    [">", "+5", 5], [">=", "-.25", -0.25], ["<", "0.005", 0.005], ["<=", "0", 0],
    ["=", "''", ""], ["=", "''''", "'"], ["=", "'a''''b'", "a''b"],
    ["=", "'line one\nline two'", "line one\nline two"],
  ];
  for (const [op, sql, value] of cases) {
    assert.deepEqual(parse(`select * from data where v${op}${sql}`).where, [
      { column: "v", op, value },
    ]);
  }
});

test("normalizes ORDER BY direction and defaults to ascending", () => {
  for (const suffix of ["", " asC", " dESc"]) {
    const result = parse(`select * from data order by Name${suffix} limit 02`);
    assert.deepEqual(result.orderBy, { column: "Name", direction: suffix === " dESc" ? "DESC" : "ASC" });
    assert.equal(result.limit, 2);
  }
});

function assertParseError(query) {
  assert.throws(() => parse(query), error => (
    error instanceof Error && error.code === "SQL_PARSE_ERROR" && error.message.length > 0
  ), query);
}

test("rejects malformed projections, identifiers and unsupported tables", () => {
  for (const sql of [
    "", "select from data", "select 1a from data", "select naïve from data",
    "select x, from data", "select *, x from data", "select x, * from data",
    "select avg(x) from data", "select count(x) from data", "select sum(*) from data",
    "select count() from data", "select sum(x from data", "select count(*),x from data",
    "select x,sum(y) from data", "select count(*), sum(y) from data",
    "select x as y from data", "select x y from data", "select x from dataset",
    "select x from DATA", "select x from data join data", "select x from data d",
  ]) assertParseError(sql);
});

test("rejects malformed filters and unsupported expressions", () => {
  for (const condition of [
    "", "x", "x=", "x==1", "x<>2", "x=other", "x=undefined", "x=trueish",
    "x='unterminated", "x='a''", 'x="double quotes"', "x=(1)", "x=1+2",
    "x=1 and", "x=1 or y=2", "x=5.3.2", "x=Infinity", "x=NaN",
    "x=1e3", "x=0x10", "x=- 1", "x=" + "9".repeat(400),
  ]) assertParseError("select * from data where " + condition);
});

test("enforces clause order, integer LIMIT and a single statement", () => {
  for (const tail of [
    "order v", "order by", "order by x desc asc", "order by x, y", "order by x where y=2",
    "limit", "limit -1", "limit 1.0", "limit 1e2", "limit '2'", "limit 1 limit 2",
    "limit 1 order by x", "limit " + "9".repeat(400), ";;", "; select * from data",
    "-- comment", "/* comment */", "; @", "group by x",
  ]) assertParseError("select * from data " + tail);
  for (const term of ["count(*)", "sum(x)"]) {
    assertParseError(`select ${term} from data where x>3 order by x`);
  }
});

test("reports non-string query arguments as invalid input types", () => {
  for (const query of [null, undefined, 3, {}, ["select * from data"]]) {
    assert.throws(() => parse(query), { code: "QUERY_TYPE_ERROR" });
  }
});
