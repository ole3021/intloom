import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { execute } from './engine.mjs';

async function run() {
  let query;
  let rows;
  try {
    const { values } = parseArgs({
      options: { input: { type: 'string' }, query: { type: 'string' } },
    });
    if (!values.input || values.query === undefined) {
      throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
    }
    query = values.query;
    const bytes = await readFile(values.input);
    rows = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw Object.assign(new Error(error.message), { code: 'QUERY_TYPE_ERROR' });
  }
  return execute(query, rows);
}

try {
  process.stdout.write(JSON.stringify(await run()) + '\n');
} catch (error) {
  const { code = 'QUERY_TYPE_ERROR', message } = error;
  process.stderr.write(JSON.stringify({ error: { code, message } }) + '\n');
  process.exitCode = 1;
}
