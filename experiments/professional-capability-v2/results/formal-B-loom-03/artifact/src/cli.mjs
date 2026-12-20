import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  addIssue, deleteIssue, importSnapshot, invalid, isRecord, LedgerError, listIssues, updateIssue,
} from './issues.mjs';
import { mutateStore, readStore } from './store.mjs';

function run() {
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
    invalid('The request must be valid JSON.');
  }
  if (!isRecord(request)) invalid('The request must be an object.');
  const path = resolve(values.store);
  switch (request.action) {
    case 'list': return listIssues(readStore(path), request);
    case 'export': return readStore(path);
    case 'import': return mutateStore(path, state => importSnapshot(state, request.data));
    case 'add': return mutateStore(path, state => addIssue(state, request));
    case 'update': return mutateStore(path, state => updateIssue(state, request));
    case 'delete': return mutateStore(path, state => deleteIssue(state, request));
    default: invalid('Unknown or missing action.');
  }
}

try {
  console.log(JSON.stringify({ ok: true, data: run() }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORAGE_ERROR';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
