# StreamQL

StreamQL runs SQL queries against an in-memory array of JSON records. The parser, engine, and CLI use Node.js 26 built-ins. You can run them directly from this directory.

## Command line

Save the following array as `books.json` in UTF-8.

```json
[
  {"title":"North","score":3},
  {"title":"West","score":5},
  {"title":"East"}
]
```

Run this query to find the highest-scoring title with a score of at least 3.

```sh
node src/cli.mjs --input books.json --query 'SELECT title FROM data WHERE score >= 3 ORDER BY score DESC LIMIT 1'
```

The command prints `[{"title":"West"}]` to stdout and exits with status 0. On failure it writes a single JSON object to stderr and exits with status 1. For example, selecting `author` from these records produces `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column: author"}}`.

## JavaScript API

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const rows = [{ score: 3 }, { score: 5 }, {}];
const query = 'SELECT SUM(score) FROM data WHERE score >= 3';
const ast = parse(query);
// ast.select is [{ kind: 'sum', name: 'score' }]
const result = execute(query, rows);
// result is [{ sum: 8 }]
```

`parse(query)` returns an object with `select`, `table`, `where`, `orderBy`, and `limit`. An omitted filter gives an empty predicate array. Omitted ordering and limit give `null`. Both functions take query text. `execute` returns a fresh result array and creates a new record for each output row.

## Query syntax

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords accept any letter case. Column names are case-sensitive and match `[A-Za-z_][A-Za-z0-9_]*`. The table name is `data`. Literals include finite signed integers and decimals, booleans, `null`, and single-quoted strings. Write `'Ada''s'` for the string `Ada's`. A query can end with one semicolon.

- A column is known if it occurs on any input row. Missing fields compare and project as `null`. A star projection copies each row's own fields.
- Equality uses strict comparison. Inequalities compare two numbers or two strings. All other operand pairs fail an inequality.
- Ordering uses the filtered rows. Non-null sort keys must all be numbers or all be strings. Ties keep input order, and nulls come last in either direction. The default direction is ascending.
- `COUNT(*)` counts filtered rows. `SUM(column)` adds their numeric values and skips nulls. Both produce one row and support `LIMIT`. An aggregate with `ORDER BY` raises a parse error.
- Empty input permits any column reference. Projections return `[]`, and aggregates return `[{"count":0}]` or `[{"sum":0}]`. A zero limit returns `[]` for a valid query.

The API throws errors with a `code` property. Malformed SQL raises `SQL_PARSE_ERROR`, an absent column on nonempty input raises `UNKNOWN_COLUMN`, and invalid input or incompatible sort and sum values raise `QUERY_TYPE_ERROR`.

## Tests

Run `npm test` for all regression tests. To isolate a module, run `node --test tests/parser.test.mjs`, `node --test tests/engine.test.mjs`, or `node --test tests/cli.test.mjs`. The CLI tests run the executable against temporary JSON files.
