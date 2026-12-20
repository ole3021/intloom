import { randomUUID } from 'node:crypto'
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { invalid, isObject, LedgerError } from './errors.mjs'
import { coreIssue, validateGraph } from './issues.mjs'

function parseSnapshot(data, { requireTrimmedTitles = false } = {}) {
  if (!isObject(data) || data.version !== 1 || !Array.isArray(data.issues)
    || !Number.isSafeInteger(data.nextId) || data.nextId < 1) invalid('Invalid snapshot header.')

  const ids = new Set()
  const issues = data.issues.map(fields => {
    if (!isObject(fields)) invalid('Expected an issue object.')
    const issue = coreIssue(fields)
    if (requireTrimmedTitles && fields.title !== issue.title) invalid('Stored titles must be trimmed.')
    if (ids.has(issue.id)) invalid('Duplicate issue ID ' + issue.id + '.')
    if (Number(issue.id.slice(1)) >= data.nextId) invalid('nextId must exceed every issue ID.')
    ids.add(issue.id)
    return issue
  })
  validateGraph(issues)
  return { version: 1, nextId: data.nextId, issues }
}

export function readStore(path) {
  let bytes
  try {
    bytes = readFileSync(path)
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] }
    throw error
  }
  try {
    const state = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    return parseSnapshot(state, { requireTrimmedTitles: true })
  } catch (error) {
    if (error instanceof SyntaxError || error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA' || error instanceof LedgerError) {
      throw new LedgerError('CORRUPT_STORE', 'Invalid store: ' + error.message)
    }
    throw error
  }
}

export function importSnapshot(path, data) {
  return mutateStore(path, state => {
    const snapshot = parseSnapshot(data)
    Object.assign(state, snapshot)
    return { imported: snapshot.issues.length }
  })
}

function syncDirectory(directory) {
  if (process.platform === 'win32') return
  const fd = openSync(directory, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function createStoreDirectory(directory) {
  const firstCreated = mkdirSync(directory, { recursive: true })
  if (!firstCreated) return
  // Persist the directory entries linking newly created parents to the existing tree.
  let current = directory
  while (current !== dirname(firstCreated)) {
    current = dirname(current)
    syncDirectory(current)
  }
}

function replaceStore(path, state) {
  const directory = dirname(path)
  const temporary = join(directory, '.ledgerissue-' + randomUUID() + '.tmp')
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n')
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temporary, path)
    syncDirectory(directory)
  } finally {
    rmSync(temporary, { force: true })
  }
}

export function mutateStore(path, mutate) {
  createStoreDirectory(dirname(path))
  // SQLite supplies an OS-backed writer lock released on process death. All issue data
  // lives in the JSON file. Keep the lock file's inode stable across replacements.
  const lock = new DatabaseSync(path + '.lock', { timeout: 10000 })
  try {
    lock.exec('BEGIN IMMEDIATE')
    const state = readStore(path)
    const result = mutate(state)
    replaceStore(path, state)
    return result
  } finally {
    lock.close()
  }
}
