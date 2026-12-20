# StreamQL inventory queries

StreamQL filters, sorts and aggregates inventory records with a small SQL dialect. Run it with Node.js 26 from the project root. It uses only built-in modules.

## Query the sample inventory

Which East warehouse items have at most eight units on hand?

```sh
node src/cli.mjs --format csv --input examples/inventory.csv \
  --query "SELECT sku, stock FROM data WHERE warehouse = 'East' AND stock <= '0008' ORDER BY stock"
```

```json
[{"sku":"0007","stock":"0004"},{"sku":"0110","stock":"0008"}]
```

The sample uses four-digit stock counts, so their lexical order also orders them by quantity. With variable-width text, `'10'` sorts before `'2'`. Use single-quoted SQL literals to match CSV text, including SKUs with leading zeros.

Which items are awaiting a stock count?

```sh
node src/cli.mjs --format csv --input examples/inventory.csv \
  --query "SELECT warehouse, sku, note FROM data WHERE stock = null"
```

```json
[{"warehouse":"West","sku":"0215","note":"Awaiting count"}]
```

CSV files start with one header row of unique, case-sensitive column names. Names must match `[A-Za-z_][A-Za-z0-9_]*`. Every subsequent record must have the same number of cells. LF and CRLF endings are supported, and the final newline is optional. Double-quote cells containing commas or newlines and double each embedded double quote. Nonempty cells keep their exact text, including whitespace. Both an empty cell and `""` become null.

## JSON input and the module API

Omit `--format` to read a JSON array of records. JSON retains its value types. For a file containing `[{"sku":"0007","stock":4},{"sku":"0042","stock":12}]`, this command prints `[{"sum":16}]`.

```sh
node src/cli.mjs --input inventory.json --query "SELECT SUM(stock) FROM data"
```

In an ES module at the project root, use `parse` to inspect a query and `execute` to run it against an array.

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const sql = 'SELECT sku FROM data WHERE stock >= 10 ORDER BY stock DESC LIMIT 1';
const statement = parse(sql); // select, table, where, orderBy, limit
const result = execute(sql, [{ sku: '0007', stock: 4 }, { sku: '0042', stock: 12 }]);
// result is [{ sku: '0042' }]
```

## Query reference

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords ignore case. Identifiers preserve case, and the table name is always `data`. One trailing semicolon is optional. Literals include signed decimal numbers, booleans, null and single-quoted strings. Write an apostrophe inside a string as two apostrophes, as in `'Bob''s bin'`.

- Equality is strict. Ordering predicates compare two numbers or two strings of the same type. Null, booleans and mixed types do not satisfy ordering predicates.
- Missing fields count as null in predicates and named projections. `SELECT *` copies each record with its actual fields. Queries leave the input array, its order and its records intact.
- Sorting follows filtering and defaults to ascending order. Ties retain their input order, and nulls come last in either direction. Non-null sort values must be uniformly numeric or uniformly strings.
- `COUNT(*)` counts filtered rows. `SUM(column)` skips nulls and requires numeric values in every other filtered cell. Each aggregate is a standalone projection and yields one row, including a zero count or sum on empty input. `ORDER BY` is invalid on aggregates. `LIMIT` caps the final result, including an aggregate row.

The CLI writes a JSON array to stdout on success (exit 0). On failure it writes a JSON object such as `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column \"quantity\""}}` to stderr (exit 1). Module errors also expose a `code` property.

| Code | Meaning |
| --- | --- |
| `SQL_PARSE_ERROR` | Invalid SQL syntax, unsupported clause or unknown table. |
| `UNKNOWN_COLUMN` | A referenced column is absent from every input record. An empty array allows any column reference. |
| `QUERY_TYPE_ERROR` | Invalid input, malformed CSV or JSON, or an unsupported value type for an operation. |

Run all parser, engine and CLI regressions with `npm test`.
