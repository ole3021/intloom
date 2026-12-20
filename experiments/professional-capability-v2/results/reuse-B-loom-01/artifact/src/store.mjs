import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError, readSnapshot } from './model.mjs';

export function loadStore(path) {
  let contents;
  try {
    contents = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }
  if (!isUtf8(contents)) {
    throw new LedgerError('CORRUPT_STORE', 'Store contains invalid UTF-8.');
  }
  try {
    return readSnapshot(JSON.parse(contents.toString('utf8')));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof LedgerError) {
      throw new LedgerError('CORRUPT_STORE', `Invalid store: ${error.message}`);
    }
    throw error;
  }
}

function saveStore(path, snapshot) {
  const directory = dirname(path);
  const temporary = join(directory, `.ledgerissue-${randomUUID()}.tmp`);
  const file = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(file, JSON.stringify(snapshot) + '\n');
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  if (process.platform !== 'win32') {
    const handle = openSync(directory, 'r');
    try {
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
  }
}

export function mutateStore(path, mutate) {
  mkdirSync(dirname(path), { recursive: true });
  // SQLite supplies an OS-managed writer lock, released even if the CLI dies.
  // The sidecar contains no issue data. Keep its name stable across JSON renames.
  const lock = new DatabaseSync(path + '.lock', { timeout: 10000 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const snapshot = loadStore(path);
    const result = mutate(snapshot);
    saveStore(path, snapshot);
    return result;
  } finally {
    lock.close();
  }
}
