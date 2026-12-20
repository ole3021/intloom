import { parseArgs } from 'node:util';
import { invalid, LedgerError } from './errors.mjs';
import { isRecord, listIssues, mutateIssues } from './issues.mjs';
import { changeStore, readStore } from './store.mjs';

function run() {
  let values;
  try {
    ({ values } = parseArgs({ options: { store: { type: 'string' }, request: { type: 'string' } } }));
  } catch (error) {
    invalid(error.message);
  }
  if (!values.store || !values.request) invalid('Both --store FILE and --request JSON are required');

  let request;
  try {
    request = JSON.parse(values.request);
  } catch {
    invalid('The request must be valid JSON');
  }
  if (!isRecord(request)) invalid('The request must be an object');

  switch (request.action) {
    case 'list':
      return listIssues(readStore(values.store), request);
    case 'export':
      return readStore(values.store);
    case 'add':
    case 'update':
    case 'delete':
    case 'import':
      return changeStore(values.store, state => mutateIssues(state, request));
    default:
      invalid('Unknown or missing action');
  }
}

try {
  console.log(JSON.stringify({ ok: true, data: run() }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_ERROR';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
