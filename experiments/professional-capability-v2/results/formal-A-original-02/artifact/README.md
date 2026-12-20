# StreamQL

StreamQL runs SQL-style queries over an in-memory array of JSON records. It uses Node.js 26 and its standard library. The input array is the table named `data`.

## Command line

For an `items.json` file containing

```json
[
  {"title":"Pencil","price":2,"available":true},
  {"title":"Brush","price":5,"available":true},
  {"title":"Paper","price":1,"available":false}
]
```

run

```sh
node src/cli.mjs --input items.json --query "SELECT title FROM data WHERE available=true ORDER BY price DESC LIMIT 1"
```

The command prints `[{"title":"Brush"}]` to stdout and exits with status 0. On failure it writes a single JSON object to stderr and exits with status 1. For example, requesting a nonexistent column yields `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column 'cost'."}}` for column `cost`.

## JavaScript API

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const rows = [{ score: 3 }, {}, { score: -1.5 }];
const query = 'SELECT SUM(score) FROM data WHERE score >= 0';
parse(query);
// { select: [{ kind: 'sum', name: 'score' }], table: 'data',
//   where: [{ column: 'score', op: '>=', value: 0 }], orderBy: null, limit: null }
execute(query, rows); // [{ sum: 3 }]
```

`parse(query)` returns the projection, table, predicates, ordering, and limit. `execute(query, rows)` accepts SQL text and returns a fresh array. Both functions throw an error with a `code` property on failure.

## Query syntax

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords ignore case. Table and column names are case-sensitive. A column name begins with an ASCII letter or underscore and may also contain digits after the first character. A single trailing semicolon is optional. Literals include finite signed integers and decimals, booleans, `null`, and single-quoted strings. Write `'O''Brien'` to match the value `O'Brien`.

- Each row must be a plain JSON record. Column lookup uses the record's own fields. A column can be absent in some rows and still appear in a query. Missing fields read as `null`.
- Equality uses strict comparison. Range predicates compare two numbers or two strings of the same type. All other pairs fail the range test.
- Filtering precedes sorting. Sorting defaults to ascending, preserves ties in input order, and places nulls last in either direction. The filtered sort keys must all be numbers or all be strings, apart from nulls.
- Named projections include every requested key. `SELECT *` makes a shallow copy of each matching record, preserving its fields. Query execution preserves the input records and their order.
- `COUNT(*)` counts filtered rows. `SUM(column)` adds their non-null numeric values. Both return one record and produce zero for an empty aggregate. Aggregates permit `WHERE` and `LIMIT`. Combining an aggregate with `ORDER BY` raises a parse error.
- `LIMIT` applies to the final result, so `LIMIT 0` also removes an aggregate row. An empty input permits any column reference.

| Error code | When it occurs |
| --- | --- |
| `SQL_PARSE_ERROR` | Malformed SQL, unsupported syntax, or a table other than `data` |
| `UNKNOWN_COLUMN` | A referenced column is absent from every record of a nonempty input |
| `QUERY_TYPE_ERROR` | Invalid input, incompatible sort or sum values, or a CLI argument or file error |

## Tests

Run `npm test` from the project root. The suite covers parsing, library execution, and command-line queries and errors. It uses Node's built-in test runner and requires no installation step.
