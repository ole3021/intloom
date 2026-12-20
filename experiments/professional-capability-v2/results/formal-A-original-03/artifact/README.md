# StreamQL

StreamQL runs a SQL query against an in-memory array of JSON records. The parser, query engine and command-line tool use Node.js 26 and its standard library. Run `npm test` from the project root to execute the regression suite.

## Query a file

Save the following array as `scores.json`.

```json
[
  {"title":"Atlas","score":7,"active":true},
  {"title":"Birch","active":true},
  {"title":"Cedar","score":9,"active":false}
]
```

```sh
node src/cli.mjs --input scores.json --query "SELECT title, score FROM data WHERE active = true ORDER BY score DESC"
```

The command exits with status 0 and writes this array to stdout.

```json
[{"title":"Atlas","score":7},{"title":"Birch","score":null}]
```

## Use the modules

```js
import { parse } from './src/parser.mjs'
import { execute } from './src/engine.mjs'

const sql = 'SELECT SUM(score) FROM data WHERE active = true'
const rows = [{ active: true, score: 7 }, { active: true }, { active: false, score: 9 }]
const result = execute(sql, rows) // [{ sum: 7 }]
const ast = parse(sql)
// {
//   select: [{ kind: 'sum', name: 'score' }], table: 'data',
//   where: [{ column: 'active', op: '=', value: true }], orderBy: null, limit: null
// }
```

`execute` accepts SQL text and returns a new array of result records. It preserves the original rows and their order. `parse` returns a plain object with the projection, table, predicates, sort specification and row limit. A query without `WHERE` has an empty predicate array.

## Query language

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords accept any letter case. The table name is `data`. Column names are case-sensitive and match `[A-Za-z_][A-Za-z0-9_]*`. Literals can be finite signed integers or decimals, `true`, `false`, `null` or single-quoted strings. Write an apostrophe inside a string twice, as in `'O''Brien'`. A statement may end with one semicolon.

- A column exists if any input row has that field. A missing field compares and projects as `null`. Selecting `*` copies each row with its original fields.
- All predicates in a `WHERE` clause must match. Equality uses strict comparison. Range comparisons require two numbers or two strings of the same type.
- `ORDER BY` sorts filtered rows numerically or lexically, including by a column outside the projection. It defaults to ascending order. Ties retain input order, and null or missing keys come last in either direction.
- `COUNT(*)` counts filtered rows. `SUM(column)` adds their non-null numeric values. Each aggregate returns one record. On empty input the aggregate value is zero, and ordinary projections return an empty array. Aggregates must appear alone and omit `ORDER BY`.
- `LIMIT` caps the result size. `LIMIT 0` returns an empty array even for an aggregate.

## Errors

Both modules throw errors with a `code` and a `message`. The CLI exits with status 1 and writes a single JSON object to stderr, for example `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"rank\""}}`.

| Code | Meaning |
| --- | --- |
| `SQL_PARSE_ERROR` | The SQL text is malformed or uses unsupported syntax. |
| `UNKNOWN_COLUMN` | A referenced column is absent from every row in a nonempty dataset. |
| `QUERY_TYPE_ERROR` | An input or data type is invalid, sort values are incompatible, or a sum cannot produce a finite number. The CLI also uses this code for argument, file and JSON errors. |
