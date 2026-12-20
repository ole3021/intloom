import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { TrackerError } from './errors.mjs';

const delay = new Int32Array(new SharedArrayBuffer(4));
const contention = new Set(['EEXIST', 'ENOTEMPTY']);
if (process.platform === 'win32') contention.add('EPERM');

function clearAbandonedLock(lock) {
  let entries;
  try {
    entries = readdirSync(lock);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (entries.length > 0) {
    const [marker] = entries;
    const match = /^(\d+)-[a-f0-9-]{36}$/.exec(marker);
    if (entries.length !== 1 || !match) throw new TrackerError('STORE_ERROR', 'Unrecognized writer lock.');
    try {
      process.kill(Number(match[1]), 0);
      return;
    } catch (error) {
      if (error.code === 'EPERM') return;
      if (error.code !== 'ESRCH') throw error;
    }
    // Each acquisition has a unique marker. A competing reaper can never
    // unlink a subsequent writer's marker using the dead owner's name.
    try {
      unlinkSync(join(lock, marker));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  try {
    rmdirSync(lock);
  } catch (error) {
    if (error.code !== 'ENOENT' && !contention.has(error.code)) throw error;
  }
}

export function withWriterLock(path, operation) {
  const dir = dirname(path);
  const key = basename(path).normalize('NFC').toLowerCase();
  const hash = createHash('sha256').update(key).digest('hex');
  const lock = join(dir, '.ledgerissue-' + hash + '.lock');
  const marker = process.pid + '-' + randomUUID();
  const staging = join(dir, '.ledgerissue-' + marker);
  mkdirSync(staging, { mode: 0o700 });
  try {
    writeFileSync(join(staging, marker), '', { flag: 'wx' });
    const deadline = performance.now() + 10_000;
    for (;;) {
      try {
        // Publishing the nonempty directory claims the lock and identifies
        // its owner in a single rename. Another such directory cannot replace it.
        renameSync(staging, lock);
        break;
      } catch (error) {
        if (!contention.has(error.code)) throw error;
        clearAbandonedLock(lock);
        if (performance.now() >= deadline) throw new TrackerError('STORE_ERROR', 'Writer lock timed out.');
        Atomics.wait(delay, 0, 0, 10);
      }
    }
    try {
      return operation();
    } finally {
      renameSync(lock, staging);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
