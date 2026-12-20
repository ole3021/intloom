import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { add, list, remove, update } from './issues.mjs'
import { parseLedgerJson, stringifyLedgerJson } from './json.mjs'
import { importSnapshot, mutateStore, readStore } from './store.mjs'
import { isObject, LedgerError, requireInput } from './validation.mjs'

function command() {
  let values
  let request
  try {
    const args = process.argv.slice(2)
    const index = args.indexOf('--store')
    // The FILE argument is literal, including a leading dash in a relative path.
    if (index >= 0 && args[index + 1]?.startsWith('-')) {
      args.splice(index, 2, '--store=' + args[index + 1])
    }
    values = parseArgs({ args, options: { store: { type: 'string' }, request: { type: 'string' } } }).values
    request = parseLedgerJson(values.request)
  } catch (error) {
    throw new LedgerError('INVALID_INPUT', error.message)
  }
  requireInput(values.store && !values.store.includes('\0'), 'Expected a store path.')
  requireInput(isObject(request), 'Expected a JSON request object.')
  const file = resolve(values.store)
  if (request.action === 'list') return list(readStore(file), request)
  if (request.action === 'export') return readStore(file)
  const mutations = new Map([['add', add], ['update', update], ['delete', remove], ['import', importSnapshot]])
  const edit = mutations.get(request.action)
  requireInput(edit, 'Expected a supported action.')
  return mutateStore(file, state => edit(state, request))
}

try {
  const data = command()
  process.stdout.write(stringifyLedgerJson({ ok: true, data }) + '\n')
} catch (error) {
  const code = error instanceof LedgerError ? error.code : 'IO_ERROR'
  process.stdout.write(JSON.stringify({ ok: false, error: { code, message: error.message } }) + '\n')
  process.exitCode = 1
}
