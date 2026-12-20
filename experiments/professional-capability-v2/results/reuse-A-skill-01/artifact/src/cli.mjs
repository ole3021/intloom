import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

function readCsv(text) {
  let offset = 0;

  function readCell() {
    if (text[offset] === '"') {
      offset++;
      const parts = [];
      while (true) {
        const quote = text.indexOf('"', offset);
        if (quote === -1) throw new Error('Unclosed quoted CSV cell');
        parts.push(text.slice(offset, quote));
        offset = quote + 1;
        if (text[offset] !== '"') return parts.join('');
        parts.push('"');
        offset++;
      }
    }
    const start = offset;
    while (offset < text.length) {
      const char = text[offset];
      if (char === ',' || char === '\n' || char === '\r') break;
      if (char === '"') throw new Error('Unexpected quote in an unquoted CSV cell');
      offset++;
    }
    return text.slice(start, offset);
  }

  function readRecord() {
    const cells = [readCell()];
    while (text[offset] === ',') {
      offset++;
      cells.push(readCell());
    }
    if (text[offset] === '\n') offset++;
    else if (text.startsWith('\r\n', offset)) offset += 2;
    else if (offset !== text.length) {
      throw new Error(`Expected a comma or CSV record ending at offset ${offset}`);
    }
    return cells;
  }

  const header = readRecord();
  if (header.some(name => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) {
    throw new Error('CSV headers must be nonempty ASCII identifiers');
  }
  if (new Set(header).size !== header.length) throw new Error('CSV headers must be unique');

  const rows = [];
  while (offset < text.length) {
    const cells = readRecord();
    if (cells.length !== header.length) {
      throw new Error(`CSV record ${rows.length + 2} has ${cells.length} cells, expected ${header.length}`);
    }
    rows.push(Object.fromEntries(header.map((name, index) => [name, cells[index] === '' ? null : cells[index]])));
  }
  return rows;
}

try {
  const { values: { input, query, format } } = parseArgs({
    options: {
      input: { type: 'string' },
      query: { type: 'string' },
      format: { type: 'string', default: 'json' },
    },
  });
  if (input === undefined || query === undefined) throw new Error('Both --input and --query are required');
  if (format !== 'csv' && format !== 'json') throw new Error('Expected csv or json for --format');
  const text = readFileSync(input, 'utf8');
  const rows = format === 'csv' ? readCsv(text) : JSON.parse(text);
  process.stdout.write(JSON.stringify(execute(query, rows)) + '\n');
} catch (error) {
  const code = ['SQL_PARSE_ERROR', 'UNKNOWN_COLUMN'].includes(error.code) ? error.code : 'QUERY_TYPE_ERROR';
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
