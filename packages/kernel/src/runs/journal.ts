import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  cursorPosition,
  cursorScope,
  encodeCursor,
  page,
  pageOptionsSchema,
  type PageOptions,
} from "../persistence/pagination.ts";
import {
  runIdSchema,
  type RunEvent,
  type JournalEntry,
  type JournalDetail,
} from "./contracts.ts";
import type { Page } from "../persistence/pagination.ts";
import {
  journalSummary,
  type RunJournalDetail,
  type RunJournalQuery,
} from "./journal-view.ts";

const journalIdSchema = z.int().positive();
const journalQuerySchema = pageOptionsSchema.extend({
  attempt: journalIdSchema.optional(),
  executionId: z.uuid().optional(),
});

function parseEntry(sequence: number, record: string) {
  const { journal: stored, ...event } = JSON.parse(record) as JournalEntry<
    number | "self"
  >;
  let journal: JournalDetail | undefined;
  if (stored) {
    const { attempt, ...links } = stored;
    journal = {
      ...links,
      ...(attempt !== undefined && {
        attempt: attempt === "self" ? sequence : attempt,
      }),
    };
  }
  return { event, journal };
}

function journalDetail(sequence: number, record: string): RunJournalDetail {
  const { event, journal } = parseEntry(sequence, record);
  const { attempt, continuation, cancellationReason, executionId } =
    journal ?? {};
  return {
    ...event,
    journalId: sequence,
    ...(executionId && { executionId }),
    ...(attempt !== undefined && { attempt }),
    ...(continuation && { continuation }),
    ...(cancellationReason !== undefined && { cancellationReason }),
  };
}

export function getRunJournal(database: DatabaseSync, journalId: number) {
  const row = database
    .prepare("SELECT record FROM run_events WHERE sequence = ?")
    .get(journalIdSchema.parse(journalId));
  return row ? journalDetail(journalId, row.record as string) : undefined;
}

export function listRunJournal(
  database: DatabaseSync,
  dataDir: string,
  runId: string,
  raw: RunJournalQuery = {},
) {
  const { cursor, limit, attempt, executionId } = journalQuerySchema.parse(raw);
  const scope = cursorScope([
    dataDir,
    "run-journal",
    runId,
    attempt,
    executionId,
  ]);
  const position = cursorPosition(cursor, scope) ?? 0;
  if (typeof position !== "number")
    throw new Error("Invalid Journal cursor position");
  if (
    !database
      .prepare("SELECT 1 FROM runs WHERE run_id = ?")
      .get(runIdSchema.parse(runId))
  )
    throw new Error(`Run does not exist: ${runId}`);
  const where = ["run_id = ?", "sequence > ?"];
  const params: (number | string)[] = [runId, position];
  if (attempt !== undefined) {
    where.push(`(json_extract(record, '$.journal.attempt') = ? OR
      (sequence = ? AND json_extract(record, '$.journal.attempt') = 'self') OR
      json_extract(record, '$.journal.continuation.from.attempt') = ?)`);
    params.push(attempt, attempt, attempt);
  }
  if (executionId !== undefined) {
    where.push(
      "COALESCE(json_extract(record, '$.data.executionId'),json_extract(record, '$.journal.executionId')) = ?",
    );
    params.push(executionId);
  }
  const rows = database
    .prepare(
      `SELECT sequence, record FROM run_events WHERE ${where.join(" AND ")} ORDER BY sequence LIMIT ?`,
    )
    .iterate(...params, limit + 1);
  const entries = Array.from(rows, (row) =>
    journalSummary(journalDetail(Number(row.sequence), row.record as string)),
  );
  return page(entries, limit, scope, (entry) => entry.journalId);
}

export function readJournal(
  database: DatabaseSync,
  dataDir: string,
  runId: string,
  raw: PageOptions,
  view: "run-events",
): Page<RunEvent>;
export function readJournal(
  database: DatabaseSync,
  dataDir: string,
  runId: string,
  raw: PageOptions,
  view: "journal",
): Page<JournalEntry>;
export function readJournal(
  database: DatabaseSync,
  dataDir: string,
  runId: string,
  raw: PageOptions,
  view: "journal" | "run-events",
) {
  const { cursor, limit } = pageOptionsSchema.parse(raw);
  const scope = cursorScope([dataDir, view, runId]);
  const position = cursorPosition(cursor, scope) ?? 0;
  if (typeof position !== "number")
    throw new Error("Invalid Run cursor position");
  const publicEvents = view === "run-events";
  const rows = database
    .prepare(
      `SELECT sequence, record FROM run_events WHERE run_id = ? AND sequence > ?
     ${publicEvents ? "AND json_extract(record, '$.journal.internalOnly') IS NULL" : ""}
     ORDER BY sequence LIMIT ?`,
    )
    .all(runId, position, limit + 1);
  const entries = rows.map((row): JournalEntry => {
    const sequence = row.sequence as number;
    const { event, journal } = parseEntry(sequence, row.record as string);
    const entry = {
      ...event,
      sequence,
      cursor: encodeCursor(scope, sequence),
    };
    if (publicEvents || !journal) return entry;
    return { ...entry, journal };
  });
  return page(entries, limit, scope, (entry) => entry.sequence);
}
