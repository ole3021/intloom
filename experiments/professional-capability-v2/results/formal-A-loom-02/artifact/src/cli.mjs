import { readFile } from 'node:fs/promises';
import { execute } from './engine.mjs';

function parseArgs(args) {
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    if ((flag !== '--input' && flag !== '--query') || options.has(flag) || i + 1 >= args.length) {
      throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
    }
    options.set(flag, args[i + 1]);
  }
  if (options.size !== 2) throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
  return { input: options.get('--input'), query: options.get('--query') };
}

if (import.meta.main) {
  try {
    const { input, query } = parseArgs(process.argv.slice(2));
    const rows = JSON.parse(await readFile(input, 'utf8'));
    const result = execute(query, rows);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    const code = ['SQL_PARSE_ERROR', 'UNKNOWN_COLUMN', 'QUERY_TYPE_ERROR'].includes(error.code)
      ? error.code
      : 'QUERY_TYPE_ERROR';
    process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
    process.exitCode = 1;
  }
}
