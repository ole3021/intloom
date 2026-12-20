import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

// Keep line endings inside quoted cells verbatim. Only record boundaries consume CRLF.
function* csvRecords(text) {
  const delimiter = /[",\r\n]/g;
  let offset = 0;
  while (offset < text.length) {
    const cells = [];
    for (;;) {
      if (text[offset] === '"') {
        const start = ++offset;
        for (;;) {
          offset = text.indexOf('"', offset);
          if (offset === -1) throw new Error('Unclosed quoted CSV cell');
          if (text[offset + 1] !== '"') break;
          offset += 2;
        }
        cells.push(text.slice(start, offset).replaceAll('""', '"'));
        offset++;
      } else {
        const start = offset;
        delimiter.lastIndex = offset;
        offset = delimiter.exec(text)?.index ?? text.length;
        cells.push(text.slice(start, offset));
      }
      if (text[offset] !== ',') break;
      offset++;
    }

    if (text.startsWith('\r\n', offset)) offset += 2;
    else if (text[offset] === '\n') offset++;
    else if (offset < text.length) throw new Error(`Unexpected character in CSV at offset ${offset}`);
    yield cells;
  }
}

function readCsv(text) {
  const records = csvRecords(text);
  const { value: header } = records.next();
  if (!header) throw new Error('Missing CSV header');
  if (!header.every(name => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) {
    throw new Error('CSV column names must be nonempty ASCII identifiers');
  }
  if (new Set(header).size !== header.length) throw new Error('Duplicate CSV column name');

  const rows = [];
  for (const cells of records) {
    if (cells.length !== header.length) {
      throw new Error(`CSV record ${rows.length + 2} has ${cells.length} cells, expected ${header.length}`);
    }
    rows.push(Object.fromEntries(header.map((name, i) => [name, cells[i] === '' ? null : cells[i]])));
  }
  return rows;
}

function main() {
  const { values } = parseArgs({ options: {
    input: { type: 'string' },
    query: { type: 'string' },
    format: { type: 'string', default: 'json' },
  } });
  if (!values.input || values.query === undefined) throw new Error('Expected --input FILE --query SQL');
  if (values.format !== 'json' && values.format !== 'csv') throw new Error('Expected --format json or csv');
  const text = readFileSync(values.input, 'utf8');
  const rows = values.format === 'csv' ? readCsv(text) : JSON.parse(text);
  const result = execute(values.query, rows);
  process.stdout.write(JSON.stringify(result) + '\n');
}

try {
  main();
} catch (error) {
  const codes = ['SQL_PARSE_ERROR', 'QUERY_TYPE_ERROR', 'UNKNOWN_COLUMN'];
  const code = codes.includes(error.code) ? error.code : 'QUERY_TYPE_ERROR';
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
