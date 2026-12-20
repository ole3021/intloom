import type { DatabaseSync } from "node:sqlite";
import type { RuntimeOwner } from "../runs/contracts.ts";
import { transaction } from "./database.ts";
import { isRunning } from "./discovery.ts";

// Both upgrades and claims check the current owner under the same write lock.
export function requireUnowned(database: DatabaseSync) {
  const row = database
    .prepare("SELECT record FROM runtime_owner WHERE singleton = 1")
    .get();
  if (row) {
    const previous = JSON.parse(row.record as string) as RuntimeOwner;
    if (isRunning(previous.pid))
      throw new Error(
        `A runtime already owns this dataDir (pid ${previous.pid})`,
      );
  }
}

export function runtimeOwnership(
  database: DatabaseSync,
  recover: () => string[],
) {
  return {
    claim(owner: RuntimeOwner, port?: number) {
      return transaction(database, () => {
        requireUnowned(database);
        database
          .prepare(
            "INSERT OR REPLACE INTO runtime_owner (singleton, record) VALUES (1, ?)",
          )
          .run(JSON.stringify({ ...owner, port }));
        return recover();
      });
    },
    release(owner: RuntimeOwner) {
      database
        .prepare(
          "DELETE FROM runtime_owner WHERE singleton = 1 AND json_extract(record, '$.id') = ?",
        )
        .run(owner.id);
    },
  };
}
