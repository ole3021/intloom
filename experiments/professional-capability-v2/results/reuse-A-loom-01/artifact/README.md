# StreamQL inventory queries

StreamQL runs SQL queries against an inventory file and prints the matching records as a JSON array. It runs locally on Node.js 26 with no dependencies to install.

## Query the sample inventory

The sample stores stock as two-digit text, so a lexical comparison against `'10'` finds items with fewer than ten units. The leading zeros in SKU and stock survive projection.

```sh
node src/cli.mjs --input examples/inventory.csv --format csv \
  --query "SELECT sku, stock FROM data WHERE warehouse = 'North' AND stock < '10' ORDER BY stock"
```

```json
[{"sku":"0007","stock":"02"}]
```

To count items that need a note, match `null`. Both an empty cell and a quoted empty cell count.

```sh
node src/cli.mjs --input examples/inventory.csv --format csv \
  --query "SELECT COUNT(*) FROM data WHERE note = null"
```

```json
[{"count":2}]
```

CSV input requires a header with unique, case-sensitive column names matching `[A-Za-z_][A-Za-z0-9_]*`. Each data record must have the same number of cells as the header. Records may end with LF or CRLF, and the final newline is optional. Enclose cells containing commas, quotes, or newlines in double quotes and double each literal quote inside them. StreamQL preserves whitespace and line endings inside cells. Every nonempty cell is a string, so in an unpadded stock column `'10'` sorts before `'2'`.

## Query JSON or use the library

Omit `--format` to read a JSON array of records. JSON keeps its numeric, boolean, string, and null types. For example, if `inventory.json` contains `[{"sku":"0007","stock":2},{"sku":"0012","stock":10}]`, the following command prints `[{"sum":12}]`.

```sh
node src/cli.mjs --input inventory.json --query 'SELECT SUM(stock) FROM data'
```

The same SQL works from an ES module in the project root.

```js
import { parse } from './src/parser.mjs';
import { execute } from './src/engine.mjs';

const sql = 'SELECT sku FROM data WHERE stock >= 5 ORDER BY stock DESC LIMIT 1';
const plan = parse(sql); // Contains select, table, where, orderBy, and limit.
const rows = [{ sku: '0007', stock: 2 }, { sku: '0012', stock: 10 }];
const result = execute(sql, rows); // [{ sku: '0012' }]
```

## Query reference

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

- Write keywords in any case. Column names and the table name `data` are case-sensitive. One trailing semicolon is optional.
- Literals include signed finite numbers, booleans, `null`, and single-quoted strings. Use `'vendor''s'` for an apostrophe. Equality compares values without converting their types. Range comparisons work on two numbers or two strings of the same type.
- Column lookup uses all input records. A missing field in a particular record reads as null. A column missing from every record raises `UNKNOWN_COLUMN`, except on empty input. A star projection copies each record's actual fields.
- Ordering applies to filtered rows and defaults to ascending. Equal sort keys retain input order. Nulls sort last in both directions. Other sort keys must be uniformly numeric or uniformly strings.
- An aggregate occupies the entire projection and accepts `WHERE` and `LIMIT`. `COUNT(*)` counts filtered rows. `SUM` accepts numeric values and skips nulls. Both return zero on empty input. `LIMIT 0` suppresses the aggregate row.

On success, the CLI writes only the JSON array to stdout and exits 0. On failure, it exits 1 and writes an error object such as `{"error":{"code":"UNKNOWN_COLUMN","message":"Unknown column: aisle"}}` to stderr. Malformed SQL uses `SQL_PARSE_ERROR`. Malformed input and incompatible data types use `QUERY_TYPE_ERROR`. The library exposes the same codes on thrown errors.

## Run the regression tests

```sh
node --run test
```
