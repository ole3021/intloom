import { parseArgs } from 'node:util';
import { LedgerError, requireInput } from './errors.mjs';
import { add, importSnapshot, isObject, list, ready, remove, update } from './issues.mjs';
import { mutateStore, readStore } from './store.mjs';

function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: { store: { type: 'string' }, request: { type: 'string' } } }));
  } catch (error) {
    throw new LedgerError('INVALID_INPUT', error.message);
  }
  requireInput(values.store && values.request, 'Both --store FILE and --request JSON are required.');
  let request;
  try {
    request = JSON.parse(values.request);
  } catch {
    throw new LedgerError('INVALID_INPUT', 'Request must contain valid JSON.');
  }
  requireInput(isObject(request), 'Request must be an object with an action.');
  switch (request.action) {
    case 'list': return list(readStore(values.store), request);
    case 'ready': return ready(readStore(values.store));
    case 'export': return readStore(values.store);
    case 'import': return mutateStore(values.store, state => importSnapshot(state, request.data));
    case 'add': return mutateStore(values.store, state => add(state, request));
    case 'update': return mutateStore(values.store, state => update(state, request));
    case 'delete': return mutateStore(values.store, state => remove(state, request));
    default: throw new LedgerError('INVALID_INPUT', 'Unknown or missing action.');
  }
}

try {
  console.log(JSON.stringify({ ok: true, data: main() }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_IO';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
