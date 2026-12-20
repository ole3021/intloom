import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { validateGraph } from './graph.mjs'
import { parseLedgerJson, stringifyLedgerJson } from './json.mjs'
import { idNumber, isObject, issueFields, LedgerError, requireInput } from './validation.mjs'

function validateSnapshot(state) {
  requireInput(isObject(state) && state.version === 1 && Array.isArray(state.issues), 'Expected a version-1 snapshot with an issues array.')
  requireInput(typeof state.nextId === 'bigint' && state.nextId >= 1n, 'Invalid nextId.')
  const seen = new Set()
  const issues = state.issues.map(issue => {
    requireInput(isObject(issue), 'Invalid saved issue.')
    const { id } = issue
    requireInput(idNumber(id) < state.nextId && !seen.has(id), 'Invalid saved issue ID or counter.')
    seen.add(id)
    const fields = issueFields(issue)
    requireInput(fields.title === issue.title, 'Saved titles must be trimmed.')
    return { id, ...fields }
  })
  validateGraph(issues)
  return { version: 1, nextId: state.nextId, issues }
}

export function importSnapshot(state, { data }) {
  const snapshot = validateSnapshot(data)
  Object.assign(state, snapshot)
  return { imported: snapshot.issues.length }
}

export function readStore(file) {
  let bytes
  try {
    bytes = readFileSync(file)
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1n, issues: [] }
    throw error
  }
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return validateSnapshot(parseLedgerJson(json))
  } catch (error) {
    throw new LedgerError('CORRUPT_STORE', 'Invalid store: ' + error.message)
  }
}

function syncDirectory(directory) {
  const fd = openSync(directory, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function replaceStore(file, state) {
  const json = stringifyLedgerJson(state) + '\n'
  const directory = dirname(file)
  const temp = join(directory, '.ledgerissue-' + randomUUID() + '.tmp')
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, json, 'utf8')
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
  syncDirectory(directory)
}

export function mutateStore(file, edit) {
  const directory = dirname(file)
  const firstCreated = mkdirSync(directory, { recursive: true })
  if (firstCreated) {
    // Persist the directory entries leading to a newly created store.
    let parent = directory
    do {
      parent = dirname(parent)
      syncDirectory(parent)
    } while (parent !== dirname(firstCreated))
  }
  // SQLite's OS-managed write lock releases on exit, including process crashes.
  // The sidecar holds no issue data. Readers only open the JSON file.
  const lockName = '.' + basename(file) + '.lock'
  // Long filenames share a lock so the sidecar and its SQLite journal both fit.
  const sidecar = Buffer.byteLength(lockName + '-journal') <= 255 ? lockName : '.ledgerissue.lock'
  const lock = new DatabaseSync(join(directory, sidecar), { timeout: 5000 })
  try {
    lock.exec('BEGIN IMMEDIATE')
    const state = readStore(file)
    const data = edit(state)
    replaceStore(file, state)
    return data
  } finally {
    lock.close()
  }
}
