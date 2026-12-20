import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { LedgerError, requireInput } from './errors.mjs';
import { add, deleteIssue, isObject, list, ready, update } from './issues.mjs';
import { importSnapshot, mutateStore, readStore } from './store.mjs';

function parseCommand() {
  let values;
  try {
    ({ values } = parseArgs({
      options: { store: { type: 'string' }, request: { type: 'string' } }
    }));
  } catch (error) {
    throw new LedgerError('INVALID_INPUT', error.message);
  }
  requireInput(values.store && values.request, 'Supply both --store FILE and --request JSON.');
  let request;
  try {
    request = JSON.parse(values.request);
  } catch {
    throw new LedgerError('INVALID_INPUT', 'Request must be valid JSON.');
  }
  requireInput(isObject(request) && typeof request.action === 'string', 'Expected a request with an action.');
  return { file: resolve(values.store), request };
}

function run() {
  const { file, request } = parseCommand();
  switch (request.action) {
    case 'list': return list(readStore(file), request);
    case 'ready': return ready(readStore(file));
    case 'export': return readStore(file);
    case 'import': return mutateStore(file, state => importSnapshot(state, request.data));
    case 'add': return mutateStore(file, state => add(state, request));
    case 'update': return mutateStore(file, state => update(state, request));
    case 'delete': return mutateStore(file, state => deleteIssue(state, request));
    default: throw new LedgerError('INVALID_INPUT', `Unknown action: ${request.action}`);
  }
}

try {
  const data = run();
  process.stdout.write(JSON.stringify({ ok: true, data }) + '\n');
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_ERROR';
  process.stdout.write(JSON.stringify({ ok: false, error: { code, message: error.message } }) + '\n');
  process.exitCode = 1;
}
