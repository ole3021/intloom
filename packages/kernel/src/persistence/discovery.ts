import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { dataDirectory, type DataOptions } from "../paths.ts";
import { transaction } from "./database.ts";

/** Inspect the scheduling claim without creating or migrating a database. */
export async function discoverOwner(options: DataOptions) {
  const directory = dataDirectory(options);
  let dataDir: string;
  let path: string;
  try {
    dataDir = await realpath(directory);
    path = join(dataDir, "system.sqlite");
    await stat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=1000");
    const row = transaction(
      db,
      () => {
        if (db.prepare("PRAGMA user_version").get()?.user_version === 0) return;
        return db
          .prepare("SELECT record FROM runtime_owner WHERE singleton=1")
          .get();
      },
      "read",
    );
    if (!row) return;
    const owner = z
      .object({
        id: z.uuid(),
        pid: z.int().positive(),
        port: z.int().min(1).max(65535).optional(),
      })
      .parse(JSON.parse(String(row.record)));
    try {
      process.kill(owner.pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
      throw error;
    }
    if (owner.port === undefined)
      throw new Error(
        `A runtime already owns this dataDir without an HTTP endpoint (pid ${owner.pid})`,
      );
    return { dataDir, instanceId: owner.id, port: owner.port };
  } finally {
    db.close();
  }
}
