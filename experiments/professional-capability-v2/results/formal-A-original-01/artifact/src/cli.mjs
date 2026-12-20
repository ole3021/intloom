import { readFileSync } from 'node:fs';
import { execute } from './engine.mjs';

function run(args) {
  const options = new Map([[args[0], args[1]], [args[2], args[3]]]);
  if (args.length !== 4 || !options.has('--input') || !options.has('--query')) {
    throw new Error('Usage: node src/cli.mjs --input FILE --query SQL');
  }

  const file = options.get('--input');
  let rows;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    rows = JSON.parse(decoder.decode(readFileSync(file)));
  } catch (error) {
    throw new Error(`Cannot load input from "${file}": ${error.message}`);
  }
  return execute(options.get('--query'), rows);
}

try {
  const result = run(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
  const { code = 'QUERY_TYPE_ERROR', message } = error;
  process.stderr.write(JSON.stringify({ error: { code, message } }) + '\n');
  process.exitCode = 1;
}
