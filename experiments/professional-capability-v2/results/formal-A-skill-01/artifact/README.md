# StreamQL

StreamQL runs a single SQL-style `SELECT` over an in-memory array of JSON records. The parser, engine and CLI use Node.js 26 and its standard library.

## Command line

Run this example from the project root.

```sh
printf '%s\n' '[{"title":"A","score":3},{"title":"B","score":7},{"title":"C"}]' > records.json
node src/cli.mjs --input records.json --query 'SELECT title FROM data WHERE score >= 3 ORDER BY score DESC LIMIT 1'
```

The command writes `[{"title":"B"}]` to stdout and exits with status 0. On failure it exits with status 1 and writes a JSON object to stderr, for example `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column: rank"}}`.

## JavaScript API

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const rows = [{ score: 4 }, {}, { score: -1 }];
const sql = 'SELECT SUM(score) FROM data';
parse(sql);
// { select: [{ kind: 'sum', name: 'score' }], table: 'data',
//   where: [], orderBy: null, limit: null }
execute(sql, rows); // [{ sum: 3 }]
```

Pass SQL text to either function. `parse` returns a statement with the fields shown above. `execute` returns a new array and preserves the input order. A wildcard produces shallow copies of the records. Named projections include every requested key, with `null` for missing fields.

## Query syntax

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords ignore case. Identifiers match `[A-Za-z_][A-Za-z0-9_]*` and are case-sensitive, including the table name `data`. A query may end with one semicolon. Literals include finite signed decimal numbers, booleans, `null` and single-quoted strings. Write `'O''Brien'` to match `O'Brien`.

- **Filtering.** All predicates must match. Equality is strict and a missing field compares as `null`. Range comparisons require two numbers or two strings of the same type.
- **Ordering.** Sorts are stable and default to `ASC`. Missing fields and nulls come last in either direction. After filtering, all non-null sort keys must be numbers or all must be strings. You can sort by a field omitted from the projection.
- **Aggregation.** Use one aggregate as the entire projection and omit `ORDER BY`. `COUNT(*)` counts filtered rows. `SUM(column)` adds their non-null numeric values. Each returns one row, including a zero for empty input. `LIMIT` applies to the final result, so `LIMIT 0` also removes an aggregate row.
- **Schema.** Each array element must be a plain JSON record. A column may occur anywhere in the input, even on a row removed by the filter. Empty input skips column checks.

## Errors and tests

The API throws an error with a `code` property. `SQL_PARSE_ERROR` identifies malformed or unsupported SQL. `UNKNOWN_COLUMN` identifies a referenced key absent from every row of a nonempty input. `QUERY_TYPE_ERROR` covers invalid input types, sort keys or sums. The CLI also uses it for file, JSON and argument errors.

Run `npm test` to execute the parser, engine and command-line regression tests.
