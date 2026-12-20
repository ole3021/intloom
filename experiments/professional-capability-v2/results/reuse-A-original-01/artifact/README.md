# StreamQL inventory analysis

StreamQL filters, sorts, and summarizes flat records with a small SQL dialect.
Run it from the project directory with Node.js 26. All commands use Node's
built-in modules and work offline.

## Query the inventory CSV

The sample in `examples/inventory.csv` keeps SKU codes and stock labels as text.
This query finds North warehouse entries whose stock label sorts at or above `'20'`.

```sh
node src/cli.mjs --input examples/inventory.csv --format csv \
  --query "SELECT sku, stock FROM data WHERE warehouse = 'North' AND stock >= '20' ORDER BY stock DESC LIMIT 3"
```

```json
[{"sku":"0007","stock":"9"},{"sku":"0012","stock":"20"},{"sku":"0021","stock":"20"}]
```

The comparison is lexical. The label `'9'` sorts above `'20'`, and `'100'`
sorts below it. Entries with equal stock keep their file order. To count
inventory records that still need a stock value, query the empty cells.

```sh
node src/cli.mjs --input examples/inventory.csv --format csv \
  --query "SELECT COUNT(*) FROM data WHERE stock = null"
```

```json
[{"count":1}]
```

The UTF-8 CSV header must contain unique, case-sensitive identifiers. Each data
record must have the same number of cells as the header. Use LF or CRLF record
endings. Enclose cells containing commas or newlines in double quotes, and
encode a double quote inside a quoted cell as `""`. Leading zeros, spaces, and
embedded line endings are preserved. Every nonempty cell is a string. Both an
empty unquoted cell and `""` become null.

## Query JSON or use the library

The CLI reads a JSON array by default. Given an `inventory.json` containing
`[{"sku":"0007","stock":9},{"sku":"0012","stock":20}]`, the command below prints
`[{"sum":29}]`. JSON numbers, booleans, strings, and null retain their types.

```sh
node src/cli.mjs --input inventory.json --query "SELECT SUM(stock) FROM data"
```

An ES module in the project root can import the parser and engine directly.

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const sql = 'SELECT sku FROM data WHERE stock >= 10 ORDER BY stock DESC LIMIT 2';
const ast = parse(sql);
// ast.orderBy is { column: 'stock', direction: 'DESC' }.
const result = execute(sql, [{ sku: '0007', stock: 9 }, { sku: '0012', stock: 20 }]);
// result is [{ sku: '0012' }]. Input records and their order are preserved.
```

`parse(query)` returns an object with `select`, `table`, `where`, `orderBy`,
and `limit`. Omitted predicates yield an empty array. Omitted ordering and
limit yield null. `execute(query, rows)` accepts the SQL string and an array of
flat records and returns a new array.

## Query reference

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

- Keywords ignore case. Table and column names are case-sensitive. The table
  name is `data`. Identifiers start with an ASCII letter or underscore and may
  continue with letters, digits, or underscores. A final semicolon is optional.
- Literals include finite signed integers and decimals, booleans, null, and
  single-quoted strings. Write `'driver''s note'` for a string with an apostrophe.
- Equality is strict. Ordering predicates compare two numbers numerically or
  two strings lexically. A null, boolean, or type mismatch makes an ordering
  predicate false.
- A column can occur in any input row. Missing fields read as null. Named
  projections include every requested key, while `*` copies each record's
  actual fields. Empty input allows any column name.
- `ORDER BY` sorts the filtered rows, defaults to ascending, preserves ties,
  and places nulls last in either direction. Its non-null values must be
  uniformly numeric or uniformly strings. Projection and limit follow sorting.
- `COUNT(*)` counts filtered records. `SUM(column)` adds their non-null
  numeric values and raises a type error for a non-null string, including CSV
  stock text. Each aggregate returns one record, with zero for an empty count
  or sum. Aggregates accept `WHERE` and `LIMIT`. A limit of zero yields `[]`.
  Combining an aggregate with another projection or with `ORDER BY` is invalid.

## Errors and tests

A successful CLI query writes its JSON array to stdout and exits 0. On
failure it exits 1 and writes a JSON object with `error.code` and
`error.message` to stderr. The library throws errors with the same codes.

| Code | Meaning |
| --- | --- |
| `SQL_PARSE_ERROR` | The query is outside the grammar. |
| `UNKNOWN_COLUMN` | A referenced column is absent from every row in nonempty input. |
| `QUERY_TYPE_ERROR` | Invalid input, malformed JSON or CSV, or incompatible operation such as summing text. |

Run the parser, engine, and CLI regression suite with `npm test`.
