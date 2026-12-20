import { randomUUID } from 'node:crypto';
import {
  closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { TrackerError } from './errors.mjs';
import { parseSnapshot } from './issues.mjs';
import { withWriterLock } from './writer-lock.mjs';

export function readStore(path) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, nextId: 1, issues: [] };
    throw error;
  }
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return parseSnapshot(JSON.parse(json));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TrackerError || error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
      throw new TrackerError('CORRUPT_STORE', 'Invalid issue store. ' + error.message);
    }
    throw error;
  }
}

function syncDirectory(directory) {
  // Windows does not support opening a directory this way for fsync.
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
  const temporary = join(directory, '.ledgerissue-' + randomUUID() + '.tmp');
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state) + '\n');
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

export function mutateStore(path, edit) {
  const directory = dirname(resolve(path));
  const firstCreated = mkdirSync(directory, { recursive: true });
  if (firstCreated) {
    // Persist the directory entries leading to a newly created store.
    for (let entry = directory; ; entry = dirname(entry)) {
      syncDirectory(dirname(entry));
      if (entry === firstCreated) break;
    }
  }

  return withWriterLock(path, () => {
    const state = readStore(path);
    const result = edit(state);
    replaceStore(path, state);
    return result;
  });
}
