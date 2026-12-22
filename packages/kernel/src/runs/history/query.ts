import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { LoomError } from "../../errors.ts";
import {
  cursorPosition,
  cursorScope,
  page,
  pageOptionsSchema,
} from "../../persistence/pagination.ts";
import { runPosition } from "../state/cursor.ts";
import { runIdSchema, type StoredHistoryEntry } from "../contracts.ts";
import {
  historySummary,
  type HistoryEntry,
  type HistoryPageOptions,
} from "./view.ts";

const historyIdSchema = z.int().positive();

export function historyDetail(sequence: number, record: string): HistoryEntry {
  const { history, ...event } = JSON.parse(record) as StoredHistoryEntry;
  const { attempt, continuation, cancellationReason, executionId } =
    history ?? {};
  return {
    ...event,
    historyId: sequence,
    ...(history?.loop && { loop: history.loop }),
    ...(history?.stepPath && { stepPath: history.stepPath }),
    ...(executionId && { executionId }),
    ...(attempt !== undefined && {
      attempt: attempt === "self" ? sequence : attempt,
    }),
    ...(continuation && { continuation }),
    ...(cancellationReason !== undefined && { cancellationReason }),
  };
}

export function getHistoryEntry(database: DatabaseSync, historyId: number) {
  const row = database
    .prepare("SELECT record FROM run_events WHERE sequence = ?")
    .get(historyIdSchema.parse(historyId));
  return row ? historyDetail(historyId, row.record as string) : undefined;
}

export function listHistory(database: DatabaseSync, runId: string) {
  if (
    !database
      .prepare("SELECT 1 FROM runs WHERE run_id = ?")
      .get(runIdSchema.parse(runId))
  )
    throw new Error(`Run does not exist: ${runId}`);
  const rows = database
    .prepare(
      "SELECT sequence, record FROM run_events WHERE run_id = ? ORDER BY sequence",
    )
    .iterate(runId);
  return Array.from(rows, (row) =>
    historySummary(historyDetail(Number(row.sequence), row.record as string)),
  );
}

export const historyPageOptionsSchema = pageOptionsSchema.extend({
  through: z.string().min(1).optional(),
});

export function historyPage(
  database: DatabaseSync,
  dataDir: string,
  runId: string,
  options: HistoryPageOptions = {},
) {
  const { limit, cursor, through } = historyPageOptionsSchema.parse(options);
  const { sequence } = runPosition(database, dataDir, runId, through);
  const scope = cursorScope([dataDir, "history", runId]);
  const position = cursorPosition(cursor, scope);
  let after = 0;
  let end = sequence;
  if (position !== undefined) {
    if (typeof position !== "string" || !/^\d+:\d+$/.test(position))
      throw new LoomError("validation", "Invalid History cursor");
    [after, end] = position.split(":").map(Number) as [number, number];
    if (
      after >= end ||
      end > sequence ||
      (through !== undefined && end !== sequence)
    )
      throw new LoomError(
        "validation",
        "History cursor does not belong to this snapshot",
      );
  }
  // Freeze the original upper bound across pages, even as new facts arrive.
  const rows = database
    .prepare(`SELECT sequence,record FROM run_events
    WHERE run_id=? AND sequence>? AND sequence<=? ORDER BY sequence LIMIT ?`)
    .all(runId, after, end, limit + 1);
  const result = page(rows, limit, scope, (row) => `${row.sequence}:${end}`);
  return {
    ...result,
    entries: result.entries.map((row) =>
      historySummary(historyDetail(Number(row.sequence), String(row.record))),
    ),
  };
}
