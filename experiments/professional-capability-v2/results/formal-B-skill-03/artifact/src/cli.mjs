import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { add, importSnapshot, LedgerError, list, remove, requireObject, update } from './issues.mjs';
import { mutateStore, readStore } from './store.mjs';

function argumentsForRequest() {
  try {
    const stringOption = { type: 'string', multiple: true };
    const { values } = parseArgs({
      options: { store: stringOption, request: stringOption },
    });
    if (values.store?.length !== 1 || !values.store[0] || values.request?.length !== 1) {
      throw new Error('Expected one --store FILE and one --request JSON');
    }
    const request = JSON.parse(values.request[0]);
    requireObject(request, 'request');
    return { file: resolve(values.store[0]), request };
  } catch (error) {
    throw new LedgerError('INVALID_INPUT', error.message);
  }
}

function execute(file, request) {
  switch (request.action) {
    case 'list':
      return list(readStore(file), request);
    case 'export':
      return readStore(file);
    case 'import':
      return mutateStore(file, state => importSnapshot(state, request.data));
    case 'add':
      return mutateStore(file, state => add(state, request));
    case 'update':
      return mutateStore(file, state => update(state, request));
    case 'delete':
      return mutateStore(file, state => remove(state, request));
    default:
      throw new LedgerError('INVALID_INPUT', 'Expected a supported action');
  }
}

try {
  const { file, request } = argumentsForRequest();
  const data = execute(file, request);
  console.log(JSON.stringify({ ok: true, data }));
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'STORE_IO';
  console.log(JSON.stringify({ ok: false, error: { code, message: error.message } }));
  process.exitCode = 1;
}
