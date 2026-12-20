import { parseArgs } from 'node:util';
import { invalid, LedgerError } from './errors.mjs';
import { addIssue, deleteIssue, importSnapshot, isObject, listIssues, updateIssue } from './issues.mjs';
import { mutateStore, readStore } from './store.mjs';

function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: { store: { type: 'string' }, request: { type: 'string' } } }));
  } catch (error) {
    invalid(error.message);
  }
  if (!values.store || !values.request) invalid('Supply --store FILE and --request JSON.');
  let request;
  try {
    request = JSON.parse(values.request);
  } catch {
    invalid('Request must be valid JSON.');
  }
  if (!isObject(request)) invalid('Request must be a JSON object.');
  switch (request.action) {
    case 'list': return listIssues(readStore(values.store), request);
    case 'export': return readStore(values.store);
    case 'import': return mutateStore(values.store, state => importSnapshot(state, request.data));
    case 'add': return mutateStore(values.store, state => addIssue(state, request));
    case 'update': return mutateStore(values.store, state => updateIssue(state, request));
    case 'delete': return mutateStore(values.store, state => deleteIssue(state, request));
    default: invalid('Unknown or missing action.');
  }
}

try {
  const data = main();
  console.log(JSON.stringify({ ok: true, data }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_ERROR';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
