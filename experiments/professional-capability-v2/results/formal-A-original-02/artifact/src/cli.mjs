import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

const queryErrors = new Set(['SQL_PARSE_ERROR', 'QUERY_TYPE_ERROR', 'UNKNOWN_COLUMN']);

async function main() {
  const { values: { input, query } } = parseArgs({
    options: { input: { type: 'string' }, query: { type: 'string' } },
  });
  if (input === undefined || query === undefined) {
    throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
  }
  const contents = await readFile(input, 'utf8');
  let rows;
  try {
    rows = JSON.parse(contents);
  } catch (error) {
    throw new Error(`Invalid JSON in '${input}': ${error.message}`);
  }
  const result = execute(query, rows);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

try {
  await main();
} catch (error) {
  const code = queryErrors.has(error.code) ? error.code : 'QUERY_TYPE_ERROR';
  process.stderr.write(`${JSON.stringify({ error: { code, message: error.message } })}\n`);
  process.exitCode = 1;
}
