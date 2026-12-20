# StreamQL

StreamQL runs a single SQL-style query against an in-memory array of flat JSON records. The parser, engine, and command-line tool use Node.js 26 and require no package installation or network access.

## Command line

Save these records in `scores.json`.

```json
[
  {"title":"Aster","score":4,"active":true},
  {"title":"Birch","score":8,"active":false},
  {"title":"Cedar","score":6,"active":true}
]
```

```sh
node src/cli.mjs --input scores.json --query 'SELECT title FROM data WHERE active = true ORDER BY score DESC LIMIT 1'
```

The result on stdout is `[{"title":"Cedar"}]`. Supply a UTF-8 JSON file containing one array. A successful query exits with status 0. On failure the CLI exits with status 1 and writes a JSON object to stderr, for example `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"total\"."}}`.

## JavaScript API

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const rows = [{ score: 3 }, {}, { score: -1 }];
const sql = 'SELECT SUM(score) FROM data WHERE score >= 0';

parse(sql);
// { select: [{ kind: 'sum', name: 'score' }], table: 'data',
//   where: [{ column: 'score', op: '>=', value: 0 }], orderBy: null, limit: null }

execute(sql, rows); // [{ sum: 3 }]
```

`parse(query)` returns a syntax tree. An omitted `WHERE` produces an empty predicate array. Omitted `ORDER BY` and `LIMIT` produce `null`. `execute(query, rows)` takes SQL text and returns a fresh array of records. Sorting and editing a result leave the input records and their order intact.

## Query syntax

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

- Keywords ignore case. Table and column names are case-sensitive. The table name is `data`. Column identifiers start with an ASCII letter or underscore and may also contain digits after the first character.
- Literals include finite signed integers or decimals, booleans, `null`, and single-quoted strings. Double an apostrophe inside a string, as in `WHERE author = 'O''Brien'`. A statement may end with one semicolon.
- Each row must be a plain record with string keys and flat JSON values (finite numbers, strings, booleans, or null). A column may appear in only some rows. Missing fields read as null in predicates and named projections. `SELECT *` copies just the fields present in each row.
- Equality is strict. Ordering predicates compare two numbers or two strings of the same type. Other pairs do not match. After filtering, `ORDER BY` sorts numbers numerically or strings lexically. Sorting is stable, defaults to ascending, and puts null and missing values last in either direction.
- `COUNT(*)` counts filtered rows. `SUM(column)` adds their non-null numeric values. Each aggregate occupies the entire projection and returns a single record with key `count` or `sum`. Both aggregates give zero on empty input. `ORDER BY` requires a nonaggregate projection. `LIMIT` caps the final row count, so `LIMIT 0` gives `[]` even for an aggregate.

| Error code | When it occurs |
| --- | --- |
| `SQL_PARSE_ERROR` | Invalid SQL, including an unknown table, mixed aggregate projection, or trailing tokens. |
| `UNKNOWN_COLUMN` | A referenced column is absent from every input record. Empty input skips this check. |
| `QUERY_TYPE_ERROR` | Invalid input type, incompatible sort values, or an invalid sum. CLI argument, file, and JSON decoding errors also use this code. |

## Regression tests

Run `node --run test` from the project root to exercise the parser, engine, and CLI. The CLI tests launch a separate Node process and check its output streams and exit status.
