# Frozen task contracts — independent V2 evaluation

Version: 1.0.0. These requirements are identical for Original, Skill and Loom. The evaluator source and its private datasets are not supplied to generating agents. Only this document and the corresponding case requirements are public. No prior experiment material was used.

All deliverables run on Node.js 26 without installing production dependencies. Source is ESM. Every project includes a useful English README and its own regression tests. Every project includes `package.json` with `"type":"module"` and a `scripts.test` command that runs its own regression tests. No network is needed at product runtime. Do not edit any external evaluation code.

## A — StreamQL relational query engine

Build a reusable query engine, parser and command-line tool for arrays of flat JSON records. Modules may be developed independently and then integrated.

Public modules:

- `src/parser.mjs`: export `parse(query)`.
- `src/engine.mjs`: export `execute(query, rows)`, returning a new array; do not mutate the input rows or their order.
- `src/cli.mjs`: `node src/cli.mjs --input FILE --query SQL`. Success prints only the JSON result array to stdout and exits 0. Failure prints `{"error":{"code":"...","message":"..."}}` to stderr and exits 1.

Grammar:

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords are case-insensitive; identifiers are case-sensitive ASCII letters/underscore followed by letters/digits/underscore. Whitespace is flexible; one optional trailing semicolon is accepted. Literals are finite signed integers/decimals, booleans, null, or single-quoted strings with doubled apostrophes as escapes. The only table is `data`. Do not execute JavaScript or accept trailing tokens, OR, joins or mixed aggregate/nonaggregate projections.

`parse()` returns this exact shape (null for omitted order/limit, [] for no predicates):

```json
{"select":[{"kind":"column","name":"title"}],"table":"data","where":[{"column":"score","op":">=","value":3}],"orderBy":{"column":"score","direction":"DESC"},"limit":2}
```

Projection alternatives are `[{"kind":"star"}]`, `[{"kind":"count"}]`, or `[{"kind":"sum","name":"score"}]`. No aliases. An omitted order direction is `ASC`.

Semantics:

- Validate that rows is an array of non-null plain JSON records. Invalid SQL raises an Error with `code="SQL_PARSE_ERROR"`; invalid input/data types raise `QUERY_TYPE_ERROR`.
- Unknown columns (absent from every input row) raise `UNKNOWN_COLUMN`, including WHERE/ORDER BY/aggregate/projection. On an empty input array, queries return empty rows or their empty aggregate without unknown-column rejection.
- Missing fields are treated as null. Projection includes requested keys with null for missing values. `*` preserves each row's actual fields in a copied record.
- `=` and `!=` compare primitive values strictly after missing becomes null. Ordering comparisons return false if either value is null or the types differ; otherwise numbers compare numerically and strings lexically. Booleans do not support ordering comparisons.
- Apply WHERE, then stable ORDER BY, then projection and LIMIT. Null/missing values sort last in both directions. Among non-null values, all compared values must share a numeric or string type; mixed/boolean/object sort values raise `QUERY_TYPE_ERROR`.
- COUNT(*) counts filtered rows and returns `[{"count":N}]`. SUM(column) sums non-null numeric filtered values and returns `[{"sum":N}]`; empty sum is 0 and any nonnumeric non-null value raises `QUERY_TYPE_ERROR`. LIMIT applies to the one aggregate row too. ORDER BY with an aggregate is invalid SQL.
- Negative/decimal LIMIT, unterminated strings, unknown tables and malformed/trailing SQL raise SQL_PARSE_ERROR.

Provide at least one meaningful parser test, engine test and CLI test. Acceptance additionally checks cross-module integration, empty data, stable ordering, malformed input and immutability.

