# StreamQL

StreamQL runs a single SQL-style query over an in-memory array of JSON records. It runs on Node.js 26 using only built-in modules.

## Command line

Save these records in `scores.json`.

```json
[
  {"title":"Alpha","score":7},
  {"title":"Beta","score":4},
  {"title":"Gamma","score":7}
]
```

```sh
node src/cli.mjs --input scores.json --query 'SELECT title FROM data WHERE score >= 5 ORDER BY score DESC LIMIT 2'
```

The two records with equal scores retain their input order. The command exits with status 0 and prints the result to stdout.

```json
[{"title":"Alpha"},{"title":"Gamma"}]
```

On failure, the command exits with status 1 and writes a single JSON object to stderr. For example, selecting `rank` from this file produces `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"rank\"."}}`.

## JavaScript API

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const rows = [{ score: 7 }, {}, { score: null }, { score: 4 }];
const query = 'SELECT SUM(score) FROM data WHERE score >= 5';
const statement = parse(query);
// statement.select is [{ kind: 'sum', name: 'score' }]
const totals = execute(query, rows);
// totals is [{ sum: 7 }]
```

`parse(query)` returns an object with `select`, `table`, `where`, `orderBy` and `limit`. The default predicate list is empty. Omitted order and limit clauses have the value `null`. Both API functions throw errors with a `code` property.

## Query language

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

- Keywords ignore case. The table name is exactly `data`. Column names are case-sensitive and match `[A-Za-z_][A-Za-z0-9_]*`.
- Literals include finite signed integers and decimals, booleans, `null` and single-quoted strings. Double an apostrophe inside a string, as in `'O''Brien'`. One trailing semicolon is optional.
- Columns are resolved against the full input. An absent field in an individual row reads as `null`. Equality is strict, and ordering predicates compare only pairs of numbers or pairs of strings.
- Sorting follows filtering and defaults to ascending. Ties retain input order, and missing or null keys sort last in either direction. The non-null sort keys must be all numbers or all strings.
- Named projections include each requested key. A star copies each record's own fields. Results use a fresh array and leave input rows and their order intact.
- `COUNT(*)` counts matching rows. `SUM(column)` adds their non-null numeric values. Each returns one record with a lowercase `count` or `sum` key. Aggregates accept `WHERE` and `LIMIT`. A zero limit removes the aggregate row.
- Empty input allows any column reference. A projection returns `[]`, and an aggregate returns a value of zero before the limit is applied.

| Error code | Cause |
| --- | --- |
| `SQL_PARSE_ERROR` | Invalid query syntax, unsupported table or clause, or an aggregate with `ORDER BY` |
| `UNKNOWN_COLUMN` | A referenced field is absent from every record of a nonempty input |
| `QUERY_TYPE_ERROR` | Invalid input, incompatible sort keys or invalid sum values. The CLI also uses this code for argument, file and JSON decoding errors |

## Tests

Run `node --run test` or `npm test` from the project root. The suite checks parser output, engine results and immutability, and CLI exit codes and output streams.
