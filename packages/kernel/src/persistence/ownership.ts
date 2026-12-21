import type { DatabaseSync } from "node:sqlite";
import type { RuntimeOwner } from "../runs/contracts.ts";
import { transaction } from "./database.ts";
import { isRunning } from "./discovery.ts";
import type { KernelHandoff, KernelRelease } from "../protocol/control.ts";
import { activateRelease } from "./release.ts";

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
    claim(owner: RuntimeOwner, port?: number, release?: KernelRelease) {
      return transaction(database, () => {
        requireUnowned(database);
        const handoff = release && activateRelease(database, release);
        database
          .prepare(
            "INSERT OR REPLACE INTO runtime_owner (singleton, record) VALUES (1, ?)",
          )
          .run(JSON.stringify({ ...owner, port }));
        return { interrupted: recover(), handoff };
      });
    },
    beginUpgrade(handoff: KernelHandoff) {
      const result = database
        .prepare(
          "UPDATE runtime_release SET handoff=? WHERE singleton=1 AND handoff IS NULL",
        )
        .run(JSON.stringify(handoff));
      if (!result.changes)
        throw new Error("Kernel is not ready for a release handoff");
    },
    finishUpgrade(upgradeId: string) {
      database
        .prepare(
          "UPDATE runtime_release SET handoff=NULL WHERE singleton=1 AND json_extract(handoff,'$.upgradeId')=?",
        )
        .run(upgradeId);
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
