import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError } from './errors.mjs';
import { validateSnapshot } from './issues.mjs';

export function readStore(path) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }
  try {
    const json = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return validateSnapshot(JSON.parse(json));
  } catch (error) {
    throw new LedgerError('CORRUPT_STORE', `Invalid store: ${error.message}`);
  }
}

function syncDirectory(path) {
  // Node cannot open a directory for fsync on Windows.
  if (process.platform === 'win32') return;
  const fd = openSync(path, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function replaceStore(path, state) {
  const directory = dirname(path);
  const temp = join(directory, `.ledgerissue-${randomUUID()}.tmp`);
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
  syncDirectory(directory);
}

export function mutateStore(path, change) {
  const directory = dirname(path);
  const firstCreated = mkdirSync(directory, { recursive: true });
  if (firstCreated !== undefined) {
    // Persist new directory entries all the way back to the existing parent.
    const existingParent = dirname(resolve(firstCreated));
    let child = resolve(directory);
    while (child !== existingParent && child !== dirname(child)) {
      child = dirname(child);
      syncDirectory(child);
    }
  }
  // SQLite supplies an OS-backed writer lock that is released on process exit.
  // Keep its inode stable across renames of the JSON store and across writers.
  const filename = basename(path);
  // Leave room within a 255-byte filename for SQLite's lock and journal suffixes.
  // Long filenames in the same directory share one writer lock.
  const lockName = Buffer.byteLength(filename) > 240 ? '.ledgerissue-long-names.lock' : `.${filename}.lock`;
  const lock = new DatabaseSync(join(directory, lockName), { timeout: 10000 });
  try {
    lock.exec('PRAGMA journal_mode=MEMORY');
    lock.exec('BEGIN IMMEDIATE');
    const state = readStore(path);
    const result = change(state);
    replaceStore(path, state);
    return result;
  } finally {
    lock.close();
  }
}
