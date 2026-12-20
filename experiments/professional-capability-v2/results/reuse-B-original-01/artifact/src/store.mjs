import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError } from './errors.mjs';
import { readSnapshot } from './issues.mjs';

export function readStore(path) {
  let contents;
  try {
    contents = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }
  if (!isUtf8(contents)) throw new LedgerError('CORRUPT_STORE', 'Issue store contains invalid UTF-8.');
  try {
    return readSnapshot(JSON.parse(contents.toString('utf8')));
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof LedgerError)) throw error;
    throw new LedgerError('CORRUPT_STORE', 'Invalid issue store: ' + error.message);
  }
}

function writeStore(path, directory, state) {
  const temp = join(directory, '.ledgerissue-' + randomUUID() + '.tmp');
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  if (process.platform !== 'win32') {
    const parent = openSync(directory, 'r');
    try {
      fsyncSync(parent);
    } finally {
      closeSync(parent);
    }
  }
}

export function mutateStore(path, change) {
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true });
  const directory = realpathSync.native(parent);
  // The sidecar holds only an OS-managed writer lock. A process exit releases it,
  // even on a crash. All issue data and the allocation counter live in the JSON.
  const lock = new DatabaseSync(join(directory, basename(path) + '.lock'), { timeout: 5000 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const state = readStore(path);
    const result = change(state);
    writeStore(path, directory, state);
    return result;
  } finally {
    lock.close();
  }
}
