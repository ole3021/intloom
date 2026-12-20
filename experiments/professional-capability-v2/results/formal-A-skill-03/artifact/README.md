# StreamQL

StreamQL runs a SQL subset over an in-memory array of flat JSON records. It runs on Node.js 26 and uses only built-in modules.

## Command line

Save this UTF-8 JSON array as `scores.json`.

```json
[
  {"title":"Relay", "team":"O'Brien", "score":7},
  {"title":"Sprint", "team":"O'Brien", "score":9},
  {"title":"Hurdles", "team":"West", "score":10}
]
```

```sh
node src/cli.mjs --input scores.json --query "SELECT title FROM data WHERE team = 'O''Brien' ORDER BY score DESC LIMIT 1"
```

This prints `[{"title":"Sprint"}]` to stdout and exits with status 0. On failure the CLI exits with status 1 and writes a single JSON object to stderr, for example `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"rank\"."}}`.

## Library

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const sql = 'SELECT SUM(score) FROM data WHERE active = true';
const rows = [{ active: true, score: 7 }, { active: true }, { active: false, score: 9 }];
execute(sql, rows); // [{ sum: 7 }]
parse(sql);
// {
//   select: [{ kind: 'sum', name: 'score' }], table: 'data',
//   where: [{ column: 'active', op: '=', value: true }], orderBy: null, limit: null
// }
```

`parse(query)` returns the projection, table, predicates, ordering and limit. An omitted `WHERE` yields an empty predicate array. `execute(query, rows)` takes SQL text and returns a new array of result records. The input records keep their values and order.

## Query reference

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords ignore case. Table and column names are case-sensitive. Column identifiers match `[A-Za-z_][A-Za-z0-9_]*`. The table name is `data`. Use single quotes for strings and double an apostrophe inside a string. Other literals are finite signed integers or decimals, `true`, `false` and `null`. The statement may end with one semicolon.

- Each row must be a plain record with string keys and scalar JSON values. A column exists if any input record has that own field. Named projections fill missing fields with `null`. A star projection copies each record's actual fields.
- Predicates treat a missing field as `null`. Equality uses strict types. Range comparisons work between two numbers or two strings. Other type combinations fail the predicate.
- Ordering applies to filtered rows before projection. It defaults to ascending, preserves input order for ties, and places null and missing values last in either direction. The non-null sort keys must all be numbers or all be strings.
- `COUNT(*)` counts filtered rows. `SUM(column)` adds their non-null values, which must be numeric. Both aggregates return zero for an empty group. Aggregate queries accept a filter and limit. They reject `ORDER BY`.
- `LIMIT` takes an unsigned integer and caps the output row count. A zero limit also suppresses the aggregate row. Empty input skips column lookup and returns an empty array for ordinary projections.

Library errors have a `code` property. `SQL_PARSE_ERROR` identifies invalid SQL, `UNKNOWN_COLUMN` identifies a name absent from all input records, and `QUERY_TYPE_ERROR` identifies an invalid input or an incompatible operation.

## Tests

Run `node --run test` or `npm test` from the project root. The suite exercises the parser, the in-memory engine and the CLI using temporary input files.
