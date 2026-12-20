import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

  if (!isUtf8(contents)) throw new LedgerError('CORRUPT_STORE', 'Store must be UTF-8 JSON.');
  try {
    return validateSnapshot(JSON.parse(contents.toString('utf8')));
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof LedgerError)) throw error;
    throw new LedgerError('CORRUPT_STORE', 'Invalid issue store. ' + error.message);
  }
}

function replaceStore(path, directory, state) {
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
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }

  if (process.platform !== 'win32') {
    const dirFd = openSync(directory, 'r');
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  }
}

export function mutateStore(path, applyMutation) {
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true });
  // Resolve symlinks before join() can collapse a following '..' lexically.
  const directory = realpathSync.native(parent);
  // A table-free SQLite sidecar provides an OS-released lock across processes.
  // Keep its inode stable. All tracker data lives at the requested JSON path.
  const name = '.' + basename(path) + '.writer-lock';
  // Budget for SQLite's journal suffix and equivalent Unicode spellings.
  const journalBytes = Buffer.byteLength(name.normalize('NFD') + '-journal');
  const lockName = journalBytes <= 255 ? name : '.ledgerissue-long-names.writer-lock';
  const lockPath = join(directory, lockName);
  const lock = new DatabaseSync(lockPath, { timeout: 5000 });
  try {
    lock.exec('BEGIN EXCLUSIVE');
    const state = readStore(path);
    const result = applyMutation(state);
    replaceStore(path, directory, state);
    return result;
  } finally {
    lock.close();
  }
}
