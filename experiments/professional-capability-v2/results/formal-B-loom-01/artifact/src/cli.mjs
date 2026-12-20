import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isObject, requireInput, TrackerError } from './errors.mjs';
import { editIssues, listIssues } from './issues.mjs';
import { mutateStore, readStore } from './store.mjs';

function run() {
  let values;
  let request;
  try {
    ({ values } = parseArgs({ options: { store: { type: 'string' }, request: { type: 'string' } } }));
    request = JSON.parse(values.request);
  } catch {
    throw new TrackerError('INVALID_INPUT', 'Expected --store FILE and --request with valid JSON.');
  }
  requireInput(values.store, 'Expected a store path.');
  requireInput(isObject(request), 'Expected a request object.');
  const path = resolve(values.store);
  switch (request.action) {
    case 'list':
      return listIssues(readStore(path), request);
    case 'export':
      return readStore(path);
    case 'add':
    case 'update':
    case 'delete':
    case 'import':
      return mutateStore(path, state => editIssues(state, request));
    default:
      throw new TrackerError('INVALID_INPUT', 'Unknown action.');
  }
}

try {
  const data = run();
  process.stdout.write(JSON.stringify({ ok: true, data }) + '\n');
} catch (error) {
  const code = error instanceof TrackerError ? error.code : 'STORE_ERROR';
  process.stdout.write(JSON.stringify({ ok: false, error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
