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

Additional task requirements:
Apply the StreamQL engineering capability to a new inventory-analysis project. Preserve every baseline parser, engine and CLI contract. Extend only the product CLI to accept --format csv, which selects CSV INPUT for the file supplied to --input; the query result remains a JSON array on stdout. Omitting --format must retain existing JSON input behavior and JSON value types. CSV has one header row of unique nonempty baseline-compatible identifier names and data records of the same width. Parse RFC4180-style comma-separated records: quoted cells may contain commas, doubled double-quotes, and embedded LF or CRLF newlines; accept LF or CRLF record endings and an optional final newline. Preserve cell text exactly, including leading zeros and quoted whitespace; every nonempty cell is a string, and every empty cell is null, including a quoted empty cell. Do not infer numbers or booleans. These rows use the existing query engine, so compare CSV stock/value fields against single-quoted string SQL literals and keep existing lexical ordering semantics. Malformed CSV (including unclosed quotes and mismatched row width) must exit 1 with the existing stderr error envelope and code QUERY_TYPE_ERROR. Include examples/inventory.csv with warehouse, sku, stock and note columns, meaningful CSV query examples in the English README, and regression tests covering the new input mode and unchanged JSON mode. Keep all package-consumer and capability input/output interfaces unchanged; use this task as new input to the same capability package, not as a reason to modify that package.