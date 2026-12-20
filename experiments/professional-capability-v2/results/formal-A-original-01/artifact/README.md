# StreamQL

StreamQL queries an in-memory array of flat JSON records. It runs on Node.js 26 and uses only built-in modules.

## Run a query

Save this array as `books.json`.

```json
[
  {"title":"Atlas","score":3,"available":true},
  {"title":"Index","score":9,"available":false},
  {"title":"Field Notes","score":5,"available":true}
]
```

```sh
node src/cli.mjs --input books.json --query "SELECT title FROM data WHERE available = true ORDER BY score DESC LIMIT 1"
```

The command prints `[{"title":"Field Notes"}]` to stdout and exits with status 0. On failure it prints a JSON object such as `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"price\"."}}` to stderr and exits with status 1. The input file must contain a UTF-8 JSON array.

## Use the modules

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const query = "SELECT SUM(amount) FROM data WHERE customer = 'O''Brien'";
const rows = [{ customer: "O'Brien", amount: 2.5 }, { customer: "O'Brien" }];

parse(query);
// { select: [{ kind: 'sum', name: 'amount' }], table: 'data',
//   where: [{ column: 'customer', op: '=', value: "O'Brien" }],
//   orderBy: null, limit: null }

execute(query, rows); // [{ sum: 2.5 }]
```

`parse(query)` returns the projection, table name, predicates, ordering and limit. `execute(query, rows)` takes SQL text and returns a fresh array of records. The caller retains the original rows in their original order.

## Query syntax

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords are case-insensitive. The table name is `data`. Column names are case-sensitive and match `[A-Za-z_][A-Za-z0-9_]*`. A query may end with one semicolon. Literals include signed integers and decimals, booleans, null, and single-quoted strings. Inside a string, write two apostrophes for one literal apostrophe.

- Each row must be a plain record whose field values are strings, finite numbers, booleans or null. Columns may appear in only some rows. A named projection fills missing fields with null. A star projection copies each row's actual fields.
- Equality uses strict comparison, treating missing fields as null. Range comparisons match pairs of numbers or pairs of strings. Multiple predicates are combined with `AND`.
- Ordering uses the filtered rows and defaults to ascending. The non-null sort keys must all be numbers or all be strings. Numbers sort numerically and strings sort lexically. Equal keys retain input order. Null and missing keys sort last in both directions.
- `COUNT(*)` counts filtered rows. `SUM(column)` adds their non-null numeric values. Each aggregate occupies the entire projection and returns one record. An empty count or sum is zero. An aggregate query may include `WHERE` and `LIMIT`. Combining it with `ORDER BY` raises a parse error. The final limit applies even to the aggregate record.
- Column validation uses every input row before filtering. An empty array permits any column reference.

The modules throw an `Error` with a `code` property. Malformed or unsupported SQL raises `SQL_PARSE_ERROR`. A column absent from every row of a nonempty input raises `UNKNOWN_COLUMN`. Invalid arguments, records, sort keys and sum values raise `QUERY_TYPE_ERROR`.

## Tests

Run `npm test` from the project root. The suite exercises the parser and engine directly and launches the CLI as a subprocess to check output, error codes and exit status.
