import { parseArgs } from 'node:util';
import { addIssue, deleteIssue, importSnapshot, isRecord, LedgerError, listIssues, updateIssue } from './issues.mjs';
import { mutateStore, readStore } from './store.mjs';

function readCommand() {
  let values;
  try {
    ({ values } = parseArgs({ options: { store: { type: 'string' }, request: { type: 'string' } } }));
  } catch (error) {
    throw new LedgerError('INVALID_INPUT', error.message);
  }
  if (!values.store || values.request === undefined) {
    throw new LedgerError('INVALID_INPUT', 'Supply --store FILE and --request JSON.');
  }
  let request;
  try {
    request = JSON.parse(values.request);
  } catch {
    throw new LedgerError('INVALID_INPUT', 'Request must be valid JSON.');
  }
  if (!isRecord(request) || typeof request.action !== 'string') {
    throw new LedgerError('INVALID_INPUT', 'Expected a request object with an action.');
  }
  return { path: values.store, request };
}

function run() {
  const { path, request } = readCommand();
  switch (request.action) {
    case 'list': return listIssues(readStore(path), request);
    case 'export': return readStore(path);
    case 'import': return mutateStore(path, state => importSnapshot(state, request.data));
    case 'add': return mutateStore(path, state => addIssue(state, request));
    case 'update': return mutateStore(path, state => updateIssue(state, request));
    case 'delete': return mutateStore(path, state => deleteIssue(state, request));
    default: throw new LedgerError('INVALID_INPUT', 'Unknown action: ' + request.action);
  }
}

try {
  console.log(JSON.stringify({ ok: true, data: run() }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_ERROR';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
