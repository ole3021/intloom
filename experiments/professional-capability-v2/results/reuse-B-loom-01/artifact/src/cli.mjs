import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { addIssue, deleteIssue, importIssues, listIssues, readyIssues, updateIssue } from './issues.mjs';
import { isRecord, LedgerError, requireInput } from './model.mjs';
import { loadStore, mutateStore } from './store.mjs';

function argumentsAndRequest(args) {
  let values;
  let request;
  try {
    ({ values } = parseArgs({
      args, options: { store: { type: 'string' }, request: { type: 'string' } },
    }));
    requireInput(values.store && values.request, 'Both --store FILE and --request JSON are required.');
    request = JSON.parse(values.request);
  } catch (error) {
    throw new LedgerError('INVALID_INPUT', error.message);
  }
  requireInput(isRecord(request) && typeof request.action === 'string', 'Expected an object with an action.');
  return { path: resolve(values.store), request };
}

function execute({ path, request }) {
  switch (request.action) {
    case 'list': return listIssues(loadStore(path), request);
    case 'ready': return readyIssues(loadStore(path));
    case 'export': return loadStore(path);
    case 'import': return mutateStore(path, snapshot => importIssues(snapshot, request.data));
    case 'add': return mutateStore(path, snapshot => addIssue(snapshot, request));
    case 'update': return mutateStore(path, snapshot => updateIssue(snapshot, request));
    case 'delete': return mutateStore(path, snapshot => deleteIssue(snapshot, request));
    default: throw new LedgerError('INVALID_INPUT', `Unsupported action: ${request.action}`);
  }
}

try {
  const data = execute(argumentsAndRequest(process.argv.slice(2)));
  console.log(JSON.stringify({ ok: true, data }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'IO_ERROR';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
