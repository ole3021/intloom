import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError, parseSnapshot } from './issues.mjs';

export function readStore(file) {
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }

  try {
    const state = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
    return parseSnapshot(state);
  } catch (error) {
    throw new LedgerError('CORRUPT_STORE', `Invalid store: ${error.message}`);
  }
}

function syncDirectory(directory) {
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
  } finally {
    rmSync(temporary, { force: true });
  }
  syncDirectory(directory);
}

export function mutateStore(file, mutate) {
  const directory = dirname(file);
  const firstCreated = mkdirSync(directory, { recursive: true });
  if (firstCreated) {
    // Persist each newly created directory entry in its parent.
    let child = directory;
    while (child !== dirname(firstCreated)) {
      child = dirname(child);
      syncDirectory(child);
    }
  }
  // Use SQLite's OS file lock to serialize read-modify-replace across CLI processes.
  // The sidecar holds no issue data. The OS releases the lock even after SIGKILL.
  const name = `.${basename(file)}.lock`;
  // Long store names share a directory lock so the suffix fits the filesystem's name limit.
  const lockName = Buffer.byteLength(name) <= 255 ? name : '.ledgerissue.lock';
  const lock = new DatabaseSync(join(directory, lockName), { timeout: 5000 });
  try {
    lock.exec('PRAGMA journal_mode=MEMORY; BEGIN IMMEDIATE');
    const state = readStore(file);
    const result = mutate(state);
    replaceStore(file, state);
    return result;
  } finally {
    lock.close();
  }
}
