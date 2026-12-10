import type { DatabaseSync } from "node:sqlite";
import { LoomError } from "../../errors.ts";
import { transaction } from "../../persistence/database.ts";
import {
  cursorPosition,
  cursorScope,
  encodeCursor,
} from "../../persistence/pagination.ts";
import type { RunRecords } from "../records.ts";
import { readRunState } from "./projection.ts";
import { runStatus } from "../outcome.ts";
import { projectQuestion } from "../projection.ts";
import { withRunFile, type RunFile } from "../../protocol/outcome.ts";
import { historyDetail } from "../history/query.ts";
import { historySummary } from "../history/view.ts";
import {
  RunStateGapError,
  type SubscribeRunStateOptions,
  type RunStateChange,
  type RunStateSnapshot,
  type RunStateEvent,
} from "../../protocol/event.ts";

export function runStateStream(
  database: DatabaseSync,
  dataDir: string,
  runs: RunRecords,
  closed: AbortSignal,
) {
  const head = database.prepare(
    `SELECT (SELECT COALESCE(MAX(revision),0) FROM run_state_updates WHERE run_id=?) AS revision,
      (SELECT COALESCE(MAX(sequence),0) FROM run_events WHERE run_id=?) AS sequence`,
  );
  const updates = database.prepare(
    `SELECT e.sequence,e.record,u.revision,u.change FROM run_events e
      LEFT JOIN run_state_updates u ON u.history_id=e.sequence
      WHERE e.run_id=? AND e.sequence>? ORDER BY e.sequence LIMIT 100`,
  );
  function position(runId: string) {
    const row = head.get(runId, runId);
    return { revision: Number(row?.revision), sequence: Number(row?.sequence) };
  }

  // A 0.6 reader can reconnect between deliveries and still expect the full list
  // as it stood at each revision. Seed that list once from durable history.
  function filesBefore(runId: string, sequence: number): readonly RunFile[] {
    const baseline = database
      .prepare(
        `SELECT through_sequence, json_extract(record, '$.files') AS files
       FROM run_journal_baselines WHERE run_id=? AND through_sequence<?`,
      )
      .get(runId, sequence);
    const files = new Map<string, RunFile>();
    if (baseline) {
      for (const file of JSON.parse(String(baseline.files)) as RunFile[])
        files.set(file.path, file);
    }
    const receipts = database.prepare(
      `SELECT json_extract(record, '$.data') AS file FROM run_events
       WHERE run_id=? AND sequence>? AND sequence<? AND json_extract(record, '$.type')='storage'
       ORDER BY sequence`,
    );
    for (const row of receipts.iterate(
      runId,
      baseline?.through_sequence ?? 0,
      sequence,
    )) {
      const file = JSON.parse(String(row.file)) as RunFile;
      files.delete(file.path);
      files.set(file.path, file);
    }
    return [...files.values()];
  }

  return {
    snapshot(runId: string): RunStateSnapshot {
      return transaction(
        database,
        () => {
          const state = readRunState(database, runs.require(runId));
          const current = position(runId);
          return {
            state,
            revision: current.revision,
            cursor: encodeCursor(
              cursorScope([dataDir, "run-state", runId]),
              `${current.revision}:${current.sequence}`,
            ),
          };
        },
        "read",
      );
    },
    observe(
      runId: string,
      options: SubscribeRunStateOptions,
    ): AsyncIterableIterator<RunStateEvent> {
      runs.require(runId);
      const scope = cursorScope([dataDir, "run-state", runId]);
      const from = cursorPosition(options.cursor, scope);
      if (typeof from === "number") throw new RunStateGapError(runId);
      if (typeof from !== "string" || !/^\d+:\d+$/.test(from))
        throw new LoomError(
          "validation",
          "A Run state snapshot cursor is required",
        );
      const [revision, sequence] = from.split(":").map(Number) as [
        number,
        number,
      ];
      const current = position(runId);
      if (revision > current.revision || sequence > current.sequence)
        throw new RunStateGapError(runId);
      const controller = new AbortController();
      const signal = AbortSignal.any([
        closed,
        controller.signal,
        ...(options.signal ? [options.signal] : []),
      ]);
      async function* follow(position: number, applied: number) {
        let previousCursor = options.cursor;
        let files: readonly RunFile[] | undefined;
        while (!signal.aborted) {
          const rows = updates.all(runId, position);
          for (const row of rows) {
            if (signal.aborted) return;
            position = Number(row.sequence);
            const entry = historySummary(
              historyDetail(position, String(row.record)),
            );
            if (row.revision === null) {
              yield { entry };
              continue;
            }
            const next = Number(row.revision);
            if (next !== applied + 1) throw new RunStateGapError(runId);
            applied = next;
            const cursor = encodeCursor(scope, `${next}:${position}`);
            // Replayed revisions use the conclusion saved at that point in history.
            const { file, ...change } = JSON.parse(
              row.change as string,
            ) as RunStateChange;
            const set = { ...change.set };
            if (!options.fileDeltas) {
              if (file)
                set.files = withRunFile(
                  files ?? filesBefore(runId, position),
                  file,
                );
              if (set.files) files = set.files;
            }
            if (set.resultReady !== undefined)
              set.status = runStatus(set.conclusion?.status);
            if (set.recordedQuestions)
              set.recordedQuestions =
                set.recordedQuestions.map(projectQuestion);
            const updateState = {
              runId,
              previousCursor,
              cursor,
              revision: next,
              change: {
                ...change,
                set,
                ...(options.fileDeltas && file && { file }),
              },
            };
            previousCursor = cursor;
            yield { entry, updateState };
          }
          if (rows.length) continue;
          // Local commits wake immediately; other processes do not share this emitter.
          await new Promise<void>((resolve) => {
            const wake = () => {
              clearTimeout(timer);
              unsubscribe();
              signal.removeEventListener("abort", wake);
              resolve();
            };
            const timer = setTimeout(wake, 250);
            const unsubscribe = runs.subscribe(runId, wake);
            signal.addEventListener("abort", wake, { once: true });
          });
        }
      }
      const iterator = follow(sequence, revision);
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        next: () => iterator.next(),
        return: () => {
          controller.abort();
          return iterator.return(undefined);
        },
        throw: (error) => {
          controller.abort();
          return iterator.throw(error);
        },
      };
    },
  };
}
