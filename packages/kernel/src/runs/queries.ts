import type { z } from "zod";
import { summary } from "../protocol/state.ts";
import type { DatabaseSync } from "node:sqlite";
import { LoomError } from "../errors.ts";
import type { LoomBinding } from "../installations/contracts.ts";
import type { ExecutionConclusion } from "../executions/contracts.ts";
import {
  cursorPosition,
  cursorScope,
  page,
} from "../persistence/pagination.ts";
import { runStatus } from "./outcome.ts";
import { matchingRuns } from "./search.ts";
import type { HistoryMaterial } from "./projection.ts";
import {
  runIdSchema,
  runQuerySchema,
  type Question,
  type RunQuery,
  type RunRecord,
  type RunPage,
  type runReadIssueSchema,
  type RunSummary,
} from "./contracts.ts";

// State needs questions but no final value. Outcomes need the value but no questions.
const withQuestions = `json_set(record, '$.questions', (
  SELECT json_group_array(json(q.record) ORDER BY q.position)
  FROM run_questions q WHERE q.run_id=runs.run_id
))`;
const withResult = (
  base: string,
) => `CASE WHEN json_type(record,'$.resultRef') IS NULL
  THEN ${base} ELSE json_set(${base}, '$.result', json((
    SELECT json_extract(e.record,'$.data') FROM run_events e
    WHERE e.sequence=json_extract(runs.record,'$.resultRef') AND e.run_id=runs.run_id
  ))) END`;
const fullRecord = withResult(withQuestions);
const resultRecord = withResult("record");
type ReadMode = "full" | "state" | "result";

export function runQueries(database: DatabaseSync, dataDir: string) {
  function get(runId: string, mode: ReadMode = "full"): RunRecord | undefined {
    const projection =
      mode === "state"
        ? withQuestions
        : mode === "result"
          ? resultRecord
          : fullRecord;
    const row = database
      .prepare(`SELECT ${projection} AS record FROM runs WHERE run_id = ?`)
      .get(runIdSchema.parse(runId));
    if (!row) return;
    const run = JSON.parse(row.record as string) as RunRecord;
    if (mode === "full") {
      const created = database
        .prepare(
          "SELECT record FROM run_events WHERE run_id=? ORDER BY sequence LIMIT 1",
        )
        .get(runId);
      if (!created) throw new Error("History is missing its Run creation");
      return hydrate({
        ...run,
        input: JSON.parse(String(created.record)).data.input,
      });
    }
    return run;
  }
  function hydrate(run: RunRecord) {
    const { workflow: progress, runId } = run;
    if (progress) {
      const read = database.prepare(
        "SELECT material FROM run_events WHERE run_id=? AND sequence=?",
      );
      const load = (id: number): HistoryMaterial => {
        const material = read.get(runId, id)?.material;
        if (!material) throw new Error(`Missing History material at ${id}`);
        return JSON.parse(String(material));
      };
      if (progress.preparedRef) {
        const prepared = load(progress.preparedRef).prepared;
        if (!prepared) throw new Error("Missing prepared Workflow input");
        progress.input = prepared.input;
      }
      if (progress.stepInputRef)
        progress.stepInput = load(
          progress.stepInputRef,
        ).createdExecution?.input;
      const valueAt = (id: number) => {
        const commit = load(id).commit;
        if (commit?.kind !== "value")
          throw new Error(`Missing committed value at ${id}`);
        return commit.value;
      };
      if (progress.returnedRef)
        progress.returned = valueAt(progress.returnedRef);
      for (const frame of progress.stack) {
        if (frame.kind === "workflow" && frame.inputRef) {
          const call = load(frame.inputRef).commit;
          if (call?.kind !== "call")
            throw new Error("Missing child Workflow input");
          frame.input = call.input;
        }
        if (frame.kind === "loop" && frame.aggregateRef) {
          const iteration = load(frame.aggregateRef).commit;
          if (iteration?.kind !== "iterate")
            throw new Error("Missing loop aggregate");
          frame.aggregate = iteration.aggregate;
        }
      }
      for (const scope of [progress, ...progress.stack]) {
        for (const [name, id] of Object.entries(scope.refs ?? {}))
          scope.steps[name] = valueAt(id);
      }
    }
    return run;
  }
  function requireRun(runId: string, mode?: ReadMode): RunRecord {
    const run = get(runId, mode);
    if (!run)
      throw new LoomError("validation", `Run does not exist: ${runId}`, {
        details: { runId },
      });
    return run;
  }

  return {
    get,
    require: requireRun,
    exists(runId: string): boolean {
      return (
        database
          .prepare("SELECT 1 FROM runs WHERE run_id=?")
          .get(runIdSchema.parse(runId)) !== undefined
      );
    },
    receipt(requestId: string): string | undefined {
      return database
        .prepare("SELECT run_id FROM run_receipts WHERE request_id=?")
        .get(requestId)?.run_id as string | undefined;
    },
    findQuestion(questionId: string) {
      const row = database
        .prepare("SELECT run_id, record FROM run_questions WHERE question_id=?")
        .get(runIdSchema.parse(questionId));
      if (row)
        return {
          runId: String(row.run_id),
          question: JSON.parse(String(row.record)) as Question,
        };
    },
    *scan(
      raw: RunQuery = {},
      active?: { instanceId: string; ids: readonly string[] },
    ): Generator<void, RunPage> {
      const {
        cursor,
        limit,
        loomId,
        entryId,
        projectDir,
        phase,
        status,
        order,
        text,
      } = runQuerySchema.parse(raw);
      const scope = cursorScope([
        dataDir,
        "runs",
        loomId,
        phase,
        ...(entryId ? ["entry", entryId] : []),
        ...(projectDir ? ["project", projectDir] : []),
        ...(status ? [status] : []),
        ...(order === "desc" ? [order] : []),
        ...(active ? ["active", active.instanceId] : []),
        ...(text ? ["text", text] : []),
      ]);
      const position = cursorPosition(cursor, scope);
      if (position !== undefined && typeof position !== "number")
        throw new LoomError("validation", "Invalid Run cursor position");
      const candidates = (after: number | undefined, size: number) =>
        database
          .prepare(`SELECT position, run_id, phase, json_quote(json_extract(record,'$.loom')) AS loom,
          CASE WHEN json_type(record,'$.pause') IS NOT NULL THEN json_quote(json_extract(record,'$.pause')) END AS pause,
          ${text ? `${fullRecord} AS record,` : ""} json_extract(record,'$.displayName') AS displayName,
          json_extract(record,'$.entryId') AS entryId,json_extract(record,'$.entryName') AS entryName,
          json_extract(record,'$.entryKind') AS entryKind,json_extract(record,'$.createdAt') AS createdAt,
          json_extract(record,'$.updatedAt') AS updatedAt,json_extract(record,'$.result.execution.status') AS conclusion
          FROM runs WHERE (? IS NULL OR loom_id = ?) AND (? IS NULL OR phase = ?)
        AND (? IS NULL OR (conclusion IS NOT NULL) = ?)
        ${entryId ? "AND entryId = ?" : ""}
        ${projectDir ? "AND json_extract(record,'$.loom.projectDir')=?" : ""}
        ${active ? "AND run_id IN (SELECT value FROM json_each(?))" : ""}
        ${after === undefined ? "" : `AND position ${order === "desc" ? "<" : ">"} ?`}
        ORDER BY position ${order === "desc" ? "DESC" : "ASC"} LIMIT ?`)
          .all(
            loomId ?? null,
            loomId ?? null,
            phase ?? null,
            phase ?? null,
            status ?? null,
            Number(status === "ended"),
            ...(entryId ? [entryId] : []),
            ...(projectDir ? [projectDir] : []),
            ...(active ? [JSON.stringify(active.ids)] : []),
            ...(after === undefined ? [] : [after]),
            size,
          );
      const rows = text
        ? yield* matchingRuns(database, candidates, position, text, limit + 1)
        : candidates(position, limit + 1).map((row) => ({
            row,
            hits: undefined,
          }));
      const result = page<(typeof rows)[number]>(
        rows,
        limit,
        scope,
        ({ row }) => row.position as number,
      );
      const entries: RunSummary[] = [];
      const issues: z.infer<typeof runReadIssueSchema>[] = [];
      for (const { row, hits } of result.entries) {
        const item: RunSummary = {
          runId: row.run_id as string,
          loom: JSON.parse(row.loom as string) as LoomBinding,
          ...(row.displayName !== null && {
            displayName: row.displayName as string,
          }),
          ...(hits && { hits }),
          ...(row.entryId !== null && { entryId: row.entryId as string }),
          ...(row.entryName !== null && { entryName: row.entryName as string }),
          entryKind: row.entryKind as RunRecord["entryKind"],
          phase: row.phase as RunRecord["phase"],
          ...(row.pause && { pause: JSON.parse(String(row.pause)) }),
          createdAt: row.createdAt as string,
          updatedAt: row.updatedAt as string,
          status: runStatus(
            (row.conclusion ?? undefined) as
              | ExecutionConclusion["status"]
              | undefined,
          ),
          ...(row.conclusion !== null && {
            conclusion: row.conclusion as ExecutionConclusion["status"],
          }),
        };
        if (summary.safeParse(item).success) entries.push(item);
        else issues.push({ runId: item.runId, reason: "unsupported-record" });
      }
      return { ...result, entries, ...(issues.length && { issues }) };
    },
  };
}
