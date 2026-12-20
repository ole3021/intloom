import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { RunProcess } from "./contracts.ts";

const registeredProcesses = z.record(
  z.uuid(),
  z.strictObject({
    kind: z.enum(["execution", "command"]),
    pid: z.int().positive(),
  }),
);

function absent({ kind, pid }: RunProcess) {
  try {
    // A detached command's PID is also its process group ID.
    process.kill(kind === "command" ? -pid : pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

export function runProcessTracking(database: DatabaseSync) {
  const store = database.prepare(
    "UPDATE runs SET process_tracking=json_set(process_tracking, ?, json(?)) WHERE run_id=? AND process_tracking IS NOT NULL",
  );
  const remove = database.prepare(
    "UPDATE runs SET process_tracking=json_remove(process_tracking, ?) WHERE run_id=?",
  );
  const read = database.prepare(
    "SELECT process_tracking FROM runs WHERE run_id=?",
  );
  return {
    reserve(runId: string, kind: RunProcess["kind"]) {
      const key = `$."${randomUUID()}"`;
      if (!store.run(key, JSON.stringify({ kind }), runId).changes)
        throw new Error(`Cannot register a ${kind} launch for Run ${runId}`);
      return {
        started(pid: number) {
          store.run(key, JSON.stringify({ kind, pid }), runId);
        },
        closed(pid: number | undefined) {
          if (
            pid === undefined ||
            kind === "execution" ||
            absent({ kind, pid })
          )
            remove.run(key, runId);
        },
      };
    },
    status(runId: string): "untracked" | "incomplete" | "present" | "stopped" {
      const stored = read.get(runId)?.process_tracking;
      if (typeof stored !== "string") return "untracked";
      const launches = registeredProcesses.safeParse(JSON.parse(stored));
      if (!launches.success) return "incomplete";
      return Object.values(launches.data).every(absent) ? "stopped" : "present";
    },
  };
}
