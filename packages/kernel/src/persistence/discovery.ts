import { stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { busyError, isSqliteBusy } from "./busy.ts";
import { systemDatabase } from "../paths.ts";
import { transaction } from "./database.ts";
import { readRelease } from "./release.ts";
import { systemVersion, minimumSystemVersion } from "./schema.ts";

export async function installedRelease(dataDir: string) {
  const { DatabaseSync } = await import("node:sqlite");
  const path = systemDatabase(dataDir);
  try {
    await stat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const db = new DatabaseSync(path, { readOnly: true, timeout: 1000 });
  try {
    const version = Number(
      db.prepare("PRAGMA user_version").get()?.user_version,
    );
    if (version === 0) return;
    if (version < minimumSystemVersion || version > systemVersion)
      throw new Error(`Unsupported database schema version: ${version}`);
    if (version >= 15) return readRelease(db);
  } finally {
    db.close();
  }
}

const ownerSchema = z.object({
  id: z.uuid(),
  pid: z.int().positive(),
  port: z.int().min(1).max(65535).optional(),
});

export function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

/** Read an existing claim without creating, migrating or modifying the database. */
export async function discoverOwner(dataDir: string, signal?: AbortSignal) {
  const path = systemDatabase(dataDir);
  try {
    await stat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const { DatabaseSync } = await import("node:sqlite");
  function readClaim() {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      db.exec("PRAGMA busy_timeout=25");
      return transaction(
        db,
        () => {
          if (db.prepare("PRAGMA user_version").get()?.user_version === 0)
            return;
          return db
            .prepare("SELECT record FROM runtime_owner WHERE singleton=1")
            .get();
        },
        "read",
      );
    } finally {
      db.close();
    }
  }

  const start = performance.now();
  const budget = 2500;
  let attempts = 0;
  let backoff = 20;
  while (true) {
    signal?.throwIfAborted();
    attempts++;
    let row: ReturnType<typeof readClaim>;
    try {
      row = readClaim();
    } catch (cause) {
      if (!isSqliteBusy(cause)) throw cause;
      const remaining = budget - (performance.now() - start);
      if (remaining <= 0) throw busyError("discovery", start, attempts);
      await delay(Math.min(backoff, remaining), undefined, { signal });
      backoff = Math.min(100, backoff * 2);
      continue;
    }
    if (!row) return;
    const owner = ownerSchema.parse(JSON.parse(String(row.record)));
    if (!isRunning(owner.pid)) return;
    if (owner.port === undefined)
      throw new Error(
        `A runtime already owns this dataDir without an HTTP endpoint (pid ${owner.pid})`,
      );
    return { instanceId: owner.id, port: owner.port };
  }
}
