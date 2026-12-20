import { resolve } from 'node:path';
import { LedgerError, listIssues, mutateIssues, requireObject } from './issues.mjs';
import { mutateStore, readState } from './store.mjs';

function run(args) {
  const [first, value, second, other] = args;
  const storeFirst = first === '--store' && second === '--request';
  const requestFirst = first === '--request' && second === '--store';
  if (args.length !== 4 || !(storeFirst || requestFirst)) {
    throw new LedgerError('INVALID_INPUT', 'Expected --store FILE and --request JSON.');
  }
  const path = storeFirst ? value : other;
  if (!path) throw new LedgerError('INVALID_INPUT', 'Store path is empty.');
  const file = resolve(path);
  let request;
  try {
    request = JSON.parse(storeFirst ? other : value);
  } catch {
    throw new LedgerError('INVALID_INPUT', 'Request must be valid JSON.');
  }
  requireObject(request, 'Request');
  switch (request.action) {
    case 'list':
      return listIssues(readState(file), request);
    case 'export':
      return readState(file);
    case 'add':
    case 'update':
    case 'delete':
    case 'import':
      return mutateStore(file, state => mutateIssues(state, request));
    default:
      throw new LedgerError('INVALID_INPUT', 'Expected an add, list, update, delete, export or import action.');
  }
}

try {
  const data = run(process.argv.slice(2));
  process.stdout.write(JSON.stringify({ ok: true, data }) + '\n');
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_IO';
  process.stdout.write(JSON.stringify({ ok: false, error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
