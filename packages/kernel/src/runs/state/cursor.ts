import type { DatabaseSync } from "node:sqlite";
import { LoomError } from "../../errors.ts";
import { cursorPosition, cursorScope } from "../../persistence/pagination.ts";
import { RunStateGapError } from "../../protocol/event.ts";
import { runIdSchema } from "../contracts.ts";

export function runPosition(
  database: DatabaseSync,
  dataDir: string,
  runId: string,
  cursor?: string,
) {
  const head = database
    .prepare(
      `SELECT (SELECT COALESCE(MAX(revision),0) FROM run_state_updates WHERE run_id=runs.run_id) AS revision,
      (SELECT COALESCE(MAX(sequence),0) FROM run_events WHERE run_id=runs.run_id) AS sequence
      FROM runs WHERE run_id=?`,
    )
    .get(runIdSchema.parse(runId));
  if (!head)
    throw new LoomError("validation", `Run does not exist: ${runId}`, {
      details: { runId },
    });
  const scope = cursorScope([dataDir, "run-state", runId]);
  if (cursor === undefined)
    return {
      scope,
      revision: Number(head.revision),
      sequence: Number(head.sequence),
    };
  const from = cursorPosition(cursor, scope);
  if (typeof from === "number") throw new RunStateGapError(runId);
  if (typeof from !== "string" || !/^\d+:\d+$/.test(from))
    throw new LoomError(
      "validation",
      "A Run state snapshot cursor is required",
    );
  const [revision, sequence] = from.split(":").map(Number) as [number, number];
  if (revision > Number(head.revision) || sequence > Number(head.sequence))
    throw new RunStateGapError(runId);
  return { scope, revision, sequence };
}
