import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError, validateSnapshot } from './issues.mjs';

export function readStore(path) {
  let contents;
  try {
    contents = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }
  if (!isUtf8(contents)) throw new LedgerError('CORRUPT_STORE', 'The store must contain UTF-8 JSON.');
  try {
    return validateSnapshot(JSON.parse(contents.toString('utf8')));
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof LedgerError)) throw error;
    throw new LedgerError('CORRUPT_STORE', `Invalid store: ${error.message}`);
  }
}

function syncDirectory(directory) {
  // Node on Windows does not support opening directories for fsync.
  if (process.platform === 'win32') return;
  const fd = openSync(directory, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function replaceStore(path, state) {
  const directory = dirname(path);
  const temporary = join(directory, `.ledgerissue-${randomUUID()}.tmp`);
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n', 'utf8');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
    syncDirectory(directory);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function writerLockPath(path) {
  let directory = realpathSync.native(dirname(path));
  const name = `.${basename(path)}.lock`;
  // SQLite also checks for a sibling with the "-journal" suffix. Its Unix
  // pathname buffer holds 512 bytes, and a filesystem component holds 255.
  const fits = lockPath => process.platform === 'win32' || Buffer.byteLength(lockPath + '-journal') <= 512;
  const sibling = join(directory, name);
  if (Buffer.byteLength(name + '-journal') <= 255 && fits(sibling)) return sibling;

  // Long paths share a lock at the closest directory where its name fits.
  const shared = '.ledgerissue.lock';
  while (!fits(join(directory, shared))) directory = dirname(directory);
  return join(directory, shared);
}

export function mutateStore(path, apply) {
  const directory = dirname(path);
  const firstCreated = mkdirSync(directory, { recursive: true });
  if (firstCreated) {
    // Persist the parent entry for each newly created directory as well.
    for (let dir = directory; dir !== dirname(firstCreated); dir = dirname(dir)) {
      syncDirectory(dirname(dir));
    }
  }
  // A stable sidecar supplies an OS-backed writer lock. SQLite stores no issue
  // data. Closing the connection (or process termination) releases the lock.
  const lock = new DatabaseSync(writerLockPath(path), { timeout: 10_000 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const state = readStore(path);
    const result = apply(state);
    replaceStore(path, state);
    return result;
  } finally {
    lock.close();
  }
}
