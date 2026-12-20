# StreamQL

StreamQL runs a single SELECT statement over an in-memory array of JSON records.
It runs on Node.js 26 using ES modules and has no package dependencies.

## Command line

Given a file named `scores.json` with these contents,

```json
[{"title":"Ada","score":3},{"title":"Jo"},{"title":"Lin","score":7}]
```

run this command from the project root.

```sh
node src/cli.mjs --input scores.json --query "SELECT title FROM data WHERE score >= 3 ORDER BY score DESC LIMIT 2"
```

The command exits with status 0 and writes the result array to stdout.

```json
[{"title":"Lin"},{"title":"Ada"}]
```

On failure, the command exits with status 1, leaves stdout empty, and writes
one JSON error to stderr. For example, selecting `rank` from the same file gives
`{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"rank\""}}`.

## Library

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const query = 'SELECT SUM(score) FROM data WHERE active = true';
const rows = [{ score: 3, active: true }, { score: 7, active: false }];
execute(query, rows); // [{ sum: 3 }]

parse(query);
// {
//   select: [{ kind: 'sum', name: 'score' }], table: 'data',
//   where: [{ column: 'active', op: '=', value: true }],
//   orderBy: null, limit: null
// }
```

`parse(query)` returns the syntax tree without reading any rows. The projection
kind is `star`, `column`, `count`, or `sum`. Column and sum entries include a
`name`. An ORDER BY clause produces `{ column, direction }` with direction
`ASC` or `DESC`. Omitted clauses yield `where: []`, `orderBy: null`, and
`limit: null`.

`execute(query, rows)` takes SQL text and returns a new array of records.
Sorting and projection preserve the input array, its order, and its records.

## Query language

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords ignore case. Use the lowercase table name `data` and the exact case of
each field name. Column names follow `[A-Za-z_][A-Za-z0-9_]*`. Whitespace and
line breaks can separate tokens. A statement can end with one semicolon.
Literals include signed decimal numbers, booleans, null, and single-quoted
strings. Write two apostrophes for a literal apostrophe, as in `'O''Brien'`.

- Columns are resolved across all input rows. A missing field in an individual
  row reads as null. A star projection makes a shallow copy of each matching row
  with its own fields.
- WHERE applies every AND condition. Equality compares values strictly.
  Ordering predicates compare two numbers or two strings of the same type.
  Other operand combinations give false.
- ORDER BY sorts the filtered rows before projection. Its non-null values must
  be all numbers or all strings. Equal values retain input order, and null and
  missing values come last in either direction. Ascending order is the default.
- COUNT counts matching records. SUM adds their non-null numeric values. Both
  aggregates produce one row and give zero for an empty set. An aggregate must
  be the entire projection and cannot have an ORDER BY clause.
- LIMIT caps the result size, including aggregate results. Empty input accepts
  any referenced column and yields an empty array or the empty aggregate.

Both library functions throw errors with a `code` property. `SQL_PARSE_ERROR`
identifies invalid SQL, `UNKNOWN_COLUMN` identifies a column absent from every
row of a nonempty input, and `QUERY_TYPE_ERROR` identifies invalid arguments,
records, or value types. The CLI also uses `QUERY_TYPE_ERROR` for file, JSON,
and command-line argument errors.

## Tests

Run `npm test` from the project root to exercise the parser, engine, and CLI.
To run a single suite, use a command such as `node --test tests/cli.test.mjs`.
