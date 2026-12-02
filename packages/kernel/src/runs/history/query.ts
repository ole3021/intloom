import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { runIdSchema, type StoredHistoryEntry } from "../contracts.ts";
import { historySummary, type HistoryEntry } from "./view.ts";

const historyIdSchema = z.int().positive();

export function historyDetail(sequence: number, record: string): HistoryEntry {
  const { history, ...event } = JSON.parse(record) as StoredHistoryEntry;
  const { attempt, continuation, cancellationReason, exeId } = history ?? {};
  return {
    ...event,
    historyId: sequence,
    ...(exeId && { exeId }),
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
