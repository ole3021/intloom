import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync,
  renameSync, unlinkSync, writeFileSync
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LedgerError, validateState } from './issues.mjs';

export function readState(file) {
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return validateState(JSON.parse(json));
  } catch (error) {
    throw new LedgerError('CORRUPT_STORE', 'Invalid issue store. ' + error.message);
  }
}

function replaceFile(file, state) {
  const parent = dirname(file);
  const temp = join(parent, '.ledgerissue-' + randomUUID() + '.tmp');
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}

function syncDirectories(parent, firstCreated) {
  if (process.platform === 'win32') return;
  // Flush the rename and the parent entries for any directories we just made.
  const last = firstCreated ? dirname(firstCreated) : parent;
  for (let path = parent; ; path = dirname(path)) {
    const dir = openSync(path, 'r');
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
    if (path === last) return;
  }
}

export function mutateStore(file, mutate) {
  const parent = dirname(resolve(file));
  const firstCreated = mkdirSync(parent, { recursive: true });
  // SQLite supplies an OS-released interprocess lock. The sidecar stays empty.
  // Keep its inode stable across writers, including when a process is killed.
  const key = createHash('sha256').update(basename(file).normalize('NFC').toLowerCase()).digest('hex');
  const lock = new DatabaseSync(join(parent, '.ledgerissue-' + key + '.lock'), { timeout: 5000 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    const state = readState(file);
    const result = mutate(state);
    replaceFile(file, state);
    syncDirectories(parent, firstCreated);
    return result;
  } finally {
    lock.close();
  }
}
