import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

try {
  const { values } = parseArgs({
    options: { input: { type: 'string' }, query: { type: 'string' } },
    strict: true,
    allowPositionals: false,
  });
  if (values.input === undefined || values.query === undefined) {
    throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
  }

  const rows = JSON.parse(await readFile(values.input, 'utf8'));
  const result = execute(values.query, rows);
  process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
  const queryCodes = ['SQL_PARSE_ERROR', 'UNKNOWN_COLUMN', 'QUERY_TYPE_ERROR'];
  const code = queryCodes.includes(error.code) ? error.code : 'QUERY_TYPE_ERROR';
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
