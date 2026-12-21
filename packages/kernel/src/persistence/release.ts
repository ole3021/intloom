import type { DatabaseSync } from "node:sqlite";
import { lt } from "semver";
import { LoomError } from "../errors.ts";
import {
  handoffSchema,
  releaseSchema,
  type KernelRelease,
} from "../protocol/control.ts";

export function readRelease(db: DatabaseSync) {
  const row = db
    .prepare("SELECT release,handoff FROM runtime_release WHERE singleton=1")
    .get();
  if (!row) return;
  return {
    release: releaseSchema.parse(JSON.parse(String(row.release))),
    handoff:
      row.handoff === null
        ? undefined
        : handoffSchema.parse(JSON.parse(String(row.handoff))),
  };
}

export function preventDowngrade(current: string, target: string) {
  if (lt(target, current))
    throw new LoomError(
      "validation",
      `Kernel ${current} is newer than ${target}. Update the client to continue.`,
      {
        details: { reason: "kernel-downgrade", current, target },
      },
    );
}

// Called under the scheduling claim's write lock. Only the target, or the previous
// runtime recovering a failed launch, can take over a pending handoff.
export function activateRelease(db: DatabaseSync, release: KernelRelease) {
  const previous = readRelease(db);
  if (previous) {
    preventDowngrade(previous.release.kernelVersion, release.kernelVersion);
    if (
      previous.handoff &&
      previous.handoff.target.runtimeId !== release.runtimeId &&
      previous.release.runtimeId !== release.runtimeId
    )
      throw new LoomError(
        "execution",
        "A different Kernel upgrade is pending",
        {
          details: {
            reason: "upgrade-pending",
            upgradeId: previous.handoff.upgradeId,
          },
        },
      );
  }
  db.prepare(`INSERT INTO runtime_release(singleton,release) VALUES(1,?)
    ON CONFLICT(singleton) DO UPDATE SET release=excluded.release`).run(
    JSON.stringify(release),
  );
  return previous?.handoff;
}
