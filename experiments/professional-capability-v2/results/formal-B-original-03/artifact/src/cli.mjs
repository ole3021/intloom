import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { invalid, isObject, LedgerError } from './errors.mjs'
import { listIssues, mutateIssues } from './issues.mjs'
import { importSnapshot, mutateStore, readStore } from './store.mjs'

function run() {
  let store, request
  try {
    const { values } = parseArgs({ options: { store: { type: 'string' }, request: { type: 'string' } } })
    store = values.store
    request = JSON.parse(values.request)
  } catch {
    invalid('Expected --store FILE and --request with a JSON object.')
  }
  if (!store || store.includes('\0')) invalid('A store file path is required.')
  if (!isObject(request)) invalid('The request must be a JSON object.')
  const path = resolve(store)
  switch (request.action) {
    case 'list':
      return listIssues(readStore(path), request)
    case 'export':
      return readStore(path)
    case 'import':
      return importSnapshot(path, request.data)
    case 'add':
    case 'update':
    case 'delete':
      return mutateStore(path, state => mutateIssues(state, request))
    default:
      invalid('Unknown or missing action.')
  }
}

let response
try {
  response = { ok: true, data: run() }
} catch (error) {
  process.exitCode = 1
  const code = error instanceof LedgerError ? error.code : 'STORE_ERROR'
  response = { ok: false, error: { code, message: error.message } }
}
process.stdout.write(JSON.stringify(response) + '\n')
