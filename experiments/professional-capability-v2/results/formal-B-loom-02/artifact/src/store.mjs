import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError } from './errors.mjs';
import { decodeState } from './issues.mjs';

export function readStore(file) {
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }

  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return decodeState(JSON.parse(json));
  } catch (error) {
    throw new LedgerError('CORRUPT_STORE', `Invalid store: ${error.message}`);
  }
}

function syncDirectory(directory) {
  // Windows does not expose directory fsync through node:fs.
  if (process.platform === 'win32') return;
  const fd = openSync(directory, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function replaceFile(file, state) {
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
  } catch (error) {
    unlinkSync(temporary);
    throw error;
  }
  syncDirectory(directory);
}

export function changeStore(file, mutate) {
  const directory = dirname(resolve(file));
  const firstCreated = mkdirSync(directory, { recursive: true });
  if (firstCreated) {
    // Persist the names of newly created directories in their respective parents.
    for (let dir = directory; ; dir = dirname(dir)) {
      syncDirectory(dirname(dir));
      if (dir === firstCreated) break;
    }
  }

  // An empty SQLite transaction supplies an OS-released interprocess writer lock.
  // The JSON file holds all issue data. Readers see a complete file across rename.
  const lock = new DatabaseSync(resolve(`${file}.lock`), { timeout: 10_000 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const state = readStore(file);
    const result = mutate(state);
    replaceFile(file, state);
    return result;
  } finally {
    lock.close();
  }
}
