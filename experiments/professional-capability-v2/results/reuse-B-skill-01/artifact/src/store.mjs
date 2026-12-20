import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError, requireInput } from './errors.mjs';
import { coreIssue, isObject, validateDependencies } from './issues.mjs';

function validateSnapshot(snapshot) {
  requireInput(isObject(snapshot) && snapshot.version === 1 && Array.isArray(snapshot.issues),
    'Expected a version 1 snapshot with an issues array.');
  const { nextId } = snapshot;
  requireInput(Number.isSafeInteger(nextId) && nextId > 0, 'nextId must be a positive integer.');
  const issues = snapshot.issues.map(coreIssue);
  for (const issue of issues) {
    requireInput(Number(issue.id.slice(1)) < nextId, 'nextId must exceed every issue ID.');
  }
  validateDependencies(issues);
  return { version: 1, nextId, issues };
}

export function importSnapshot(state, snapshot) {
  Object.assign(state, validateSnapshot(snapshot));
  return { imported: state.issues.length };
}

export function readStore(file) {
  let content;
  try {
    content = readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }

  try {
    const snapshot = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content));
    return validateSnapshot(snapshot);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof LedgerError || error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
      throw new LedgerError('CORRUPT_STORE', `Invalid store: ${error.message}`);
    }
    throw error;
  }
}

function syncDirectory(directory) {
  // Windows does not support opening a directory for fsync through node:fs.
  if (process.platform === 'win32') return;
  const fd = openSync(directory, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function replaceStore(file, state) {
  const directory = dirname(file);
  const temporary = join(directory, `.ledgerissue-${randomUUID()}.tmp`);
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, file);
    syncDirectory(directory);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function mutateStore(file, change) {
  const directory = dirname(file);
  const firstCreated = mkdirSync(directory, { recursive: true });
  if (firstCreated) {
    // Persist new directory entries up to the first already-existing parent.
    let child = directory;
    while (child !== dirname(firstCreated)) {
      child = dirname(child);
      syncDirectory(child);
    }
  }

  // SQLite supplies a cross-process file lock released by the OS on exit.
  // Keep its empty sidecar in place so every writer locks the same inode.
  const lock = new DatabaseSync(join(directory, `.${basename(file)}.lock`), { timeout: 5000 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const state = readStore(file);
    const result = change(state);
    replaceStore(file, state);
    return result;
  } finally {
    lock.close();
  }
}
