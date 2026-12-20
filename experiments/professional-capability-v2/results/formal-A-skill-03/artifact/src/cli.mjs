import { readFile } from 'node:fs/promises';
import { execute } from './engine.mjs';

function readOptions(args) {
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    if ((name !== '--input' && name !== '--query') || options.has(name) || i + 1 >= args.length) {
      throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
    }
    options.set(name, args[i + 1]);
  }
  if (options.size !== 2) throw new Error('Both --input FILE and --query SQL are required.');
  return { input: options.get('--input'), query: options.get('--query') };
}

async function readRows(input) {
  try {
    const bytes = await readFile(input);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (cause) {
    throw new Error(`Cannot load input "${input}": ${cause.message}`, { cause });
  }
}

try {
  const { input, query } = readOptions(process.argv.slice(2));
  const rows = await readRows(input);
  process.stdout.write(JSON.stringify(execute(query, rows)) + '\n');
} catch (error) {
  const code = error.code ?? 'QUERY_TYPE_ERROR';
  process.stderr.write(JSON.stringify({ error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
