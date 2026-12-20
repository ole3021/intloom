import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "../src/parser.mjs";

test("parses a complete query and preserves identifier case", () => {
  const query = `  sEleCt Title,_id2
    FrOm data WhErE Score>=+3.75 aNd Title!='Ada''s; notes'
    OrDeR By Score dEsC LiMiT 2;  `;
  assert.deepEqual(parse(query), {
    select: [{ kind: "column", name: "Title" }, { kind: "column", name: "_id2" }],
    table: "data",
    where: [
      { column: "Score", op: ">=", value: 3.75 },
      { column: "Title", op: "!=", value: "Ada's; notes" },
    ],
    orderBy: { column: "Score", direction: "DESC" },
    limit: 2,
  });
});

test("parses the four projection forms and supplies the AST defaults", () => {
  for (const [expression, select] of [
    ["*", [{ kind: "star" }]],
    ["count ( * )", [{ kind: "count" }]],
    ["SuM(Score)", [{ kind: "sum", name: "Score" }]],
    ["count,Sum", [{ kind: "column", name: "count" }, { kind: "column", name: "Sum" }]],
  ]) {
    assert.deepEqual(parse(`SELECT ${expression} FROM data`), {
      select, table: "data", where: [], orderBy: null, limit: null,
    });
  }
});

test("parses literal types, doubled apostrophes, and every comparison operator", () => {
  const query = `SELECT * FROM data WHERE a=-12 AND b!=.5 AND c>TRUE AND d>=false
    AND e<nUlL AND f<='' AND g='''' AND h='one
two' AND i='AND ''DESC''' AND j='5'`;
  assert.deepEqual(parse(query).where, [
    { column: "a", op: "=", value: -12 },
    { column: "b", op: "!=", value: 0.5 },
    { column: "c", op: ">", value: true },
    { column: "d", op: ">=", value: false },
    { column: "e", op: "<", value: null },
    { column: "f", op: "<=", value: "" },
    { column: "g", op: "=", value: "'" },
    { column: "h", op: "=", value: "one\ntwo" },
    { column: "i", op: "=", value: "AND 'DESC'" },
    { column: "j", op: "=", value: "5" },
  ]);
});

test("accepts both ascending order forms and aggregate filters with LIMIT 0", () => {
  for (const suffix of ["", " aSc"]) {
    assert.deepEqual(parse(`SELECT * FROM data ORDER BY rank${suffix}`).orderBy,
      { column: "rank", direction: "ASC" });
  }
  assert.deepEqual(parse("SELECT COUNT(*) FROM data WHERE ok=true LIMIT 0"), {
    select: [{ kind: "count" }], table: "data",
    where: [{ column: "ok", op: "=", value: true }], orderBy: null, limit: 0,
  });
});

test("rejects invalid statements without skipping characters or trailing tokens", () => {
  for (const query of [
    "", "   ", "SELECT *", "SELECT * FROM other", "SELECT * FROM DATA",
    "SELECT 1a FROM data", "SELECT a-b FROM data", "SELECT café FROM data",
    "SELECT a, FROM data", "SELECT *,a FROM data", "SELECT a AS x FROM data",
    "SELECT count(a) FROM data", "SELECT sum(*) FROM data", "SELECT SUM() FROM data",
    "SELECT COUNT(*),x FROM data", "SELECT x,SUM(y) FROM data",
    "SELECT SUM(x) FROM data ORDER BY x", "SELECT COUNT(*) FROM data ORDER BY x",
    "SELECT * FROM data WHERE a==1", "SELECT * FROM data WHERE a<>2",
    "SELECT * FROM data WHERE a=\"text\"", "SELECT * FROM data WHERE a='bad''",
    "SELECT * FROM data WHERE a=1 AND", "SELECT * FROM data WHERE a=1 OR b=2",
    "SELECT * FROM data WHERE a=1e2", "SELECT * FROM data WHERE a=0x10",
    `SELECT * FROM data WHERE a=${"9".repeat(400)}`, "SELECT * FROM data WHERE a=NaN",
    "SELECT * FROM data WHERE a=1..5", "SELECT * FROM data WHERE a=other",
    "SELECT * FROM data JOIN data", "SELECT * FROM data ORDER x",
    "SELECT * FROM data ORDER BY x,y", "SELECT * FROM data ORDER BY x sideways",
    "SELECT * FROM data LIMIT -1", "SELECT * FROM data LIMIT 2.0",
    "SELECT * FROM data LIMIT", "SELECT * FROM data LIMIT 1 WHERE x=1",
    "SELECT * FROM data; SELECT * FROM data", "SELECT * FROM data;;",
    "SELECT * FROM data /* comment */", "SELECT * FROM data @",
  ]) {
    assert.throws(() => parse(query), { code: "SQL_PARSE_ERROR" }, query);
  }
});

test("rejects query arguments with invalid types before coercion", () => {
  for (const query of [null, undefined, 42, {}, ["SELECT * FROM data"]]) {
    assert.throws(() => parse(query), { code: "QUERY_TYPE_ERROR" });
  }
});
