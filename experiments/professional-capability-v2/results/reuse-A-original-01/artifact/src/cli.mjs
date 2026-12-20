import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

function* csvRecords(text) {
  let offset = 0;
  function readCell() {
    if (text[offset] === '"') {
      const start = ++offset;
      let quote = text.indexOf('"', start);
      while (quote !== -1 && text[quote + 1] === '"') {
        quote = text.indexOf('"', quote + 2);
      }
      if (quote === -1) throw new Error('Unclosed quoted CSV cell');
      offset = quote + 1;
      return text.slice(start, quote).replaceAll('""', '"');
    }
    const start = offset;
    while (offset < text.length && !',"\r\n'.includes(text[offset])) offset++;
    return text.slice(start, offset);
  }

  while (offset < text.length) {
    const cells = [readCell()];
    while (text[offset] === ',') {
      offset++;
      cells.push(readCell());
    }
    if (text.startsWith('\r\n', offset)) offset += 2;
    else if (text[offset] === '\n') offset++;
    else if (offset < text.length) throw new Error(`Invalid CSV delimiter at offset ${offset}`);
    yield cells;
  }
}

function parseCsv(text) {
  const records = csvRecords(text);
  const { value: header } = records.next();
  if (!header) throw new Error('Missing CSV header');
  if (!header.every(name => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) {
    throw new Error('CSV column names must be nonempty identifiers');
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

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' },
      query: { type: 'string' },
      format: { type: 'string', default: 'json' },
    },
  });
  if (values.input === undefined || values.query === undefined) {
    throw new Error('Both --input FILE and --query SQL are required');
  }
  if (values.format !== 'json' && values.format !== 'csv') throw new Error('Unknown input format');
  const text = await readFile(values.input, 'utf8');
  const rows = values.format === 'csv' ? parseCsv(text) : JSON.parse(text);
  process.stdout.write(JSON.stringify(execute(values.query, rows)) + '\n');
}

try {
  await main();
} catch (error) {
  const code = ['SQL_PARSE_ERROR', 'UNKNOWN_COLUMN'].includes(error.code) ? error.code : 'QUERY_TYPE_ERROR';
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
