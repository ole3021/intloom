import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

function argumentsForQuery() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', multiple: true },
      query: { type: 'string', multiple: true },
    },
  });
  if (values.input?.length !== 1 || values.query?.length !== 1) {
    throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
  }
  return { input: values.input[0], query: values.query[0] };
}

try {
  const { input, query } = argumentsForQuery();
  const rows = JSON.parse(await readFile(input, 'utf8'));
  const result = execute(query, rows);
  process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
  const queryCodes = ['SQL_PARSE_ERROR', 'UNKNOWN_COLUMN', 'QUERY_TYPE_ERROR'];
  const code = queryCodes.includes(error.code) ? error.code : 'QUERY_TYPE_ERROR';
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
