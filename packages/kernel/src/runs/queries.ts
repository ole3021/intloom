import { resolve } from "node:path";
import { loomManifestSchema, singleEntryId } from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { summary } from "../protocol/state.ts";
import { recordedPackageSchema } from "../installations/contracts.ts";
import type { DatabaseSync } from "node:sqlite";
import { LoomError } from "../errors.ts";
import type { LoomBinding } from "../installations/contracts.ts";
import type { ExeResult } from "../executions/contracts.ts";
import {
  cursorPosition,
  cursorScope,
  page,
} from "../persistence/pagination.ts";
import { runStatus } from "./outcome.ts";
import { matchingRuns } from "./search.ts";
import { projectQuestion, projectRunQuestions } from "./projection.ts";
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

const registeredCode = z.object({
  directory: z.string(),
  packagePath: z.string(),
  manifest: z.object({
    schemaVersion: z.string(),
    package: recordedPackageSchema,
    entry: z.object({ kind: z.literal("code") }),
    output: loomManifestSchema.shape.output,
  }),
});

// Only full reads and text search need the ordered question collection.
const fullRecord = `json_set(record, '$.questions', (
  SELECT json_group_array(json(q.record) ORDER BY q.position)
  FROM run_questions q WHERE q.run_id=runs.run_id
))`;

export function runQueries(database: DatabaseSync, dataDir: string) {
  function get(runId: string): RunRecord | undefined {
    const row = database
      .prepare(`SELECT ${fullRecord} AS record FROM runs WHERE run_id = ?`)
      .get(runIdSchema.parse(runId));
    return row
      ? projectRunQuestions(JSON.parse(row.record as string) as RunRecord)
      : undefined;
  }
  function requireRun(runId: string): RunRecord {
    const run = get(runId);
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
          question: projectQuestion(JSON.parse(String(row.record)) as Question),
        };
    },
    legacyOutputs(run: RunRecord) {
      if (run.entryKind !== "code" || run.loom.source !== "installed") return;
      if (
        !database
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='installations'",
          )
          .get()
      )
        return;
      const row = database
        .prepare("SELECT record FROM installations WHERE name=? AND version=?")
        .get(run.loom.name, run.loom.version);
      if (!row) return;
      const parsed = registeredCode.safeParse(JSON.parse(String(row.record)));
      if (!parsed.success) return;
      const { directory, packagePath, manifest } = parsed.data;
      if (
        resolve(directory, packagePath) === run.loom.directory &&
        manifest.package.name === run.loom.name &&
        manifest.package.version === run.loom.version &&
        manifest.schemaVersion === run.loom.schemaVersion
      )
        return manifest.output;
    },
    *scan(
      raw: RunQuery = {},
      active?: { instanceId: string; ids: readonly string[] },
    ): Generator<void, RunPage> {
      const { cursor, limit, loomId, entryId, phase, status, order, text } =
        runQuerySchema.parse(raw);
      const scope = cursorScope([
        dataDir,
        "runs",
        loomId,
        phase,
        ...(entryId ? ["entry", entryId] : []),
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
        ${entryId ? "AND coalesce(entryId, ?) = ?" : ""}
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
            ...(entryId ? [singleEntryId, entryId] : []),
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
            (row.conclusion ?? undefined) as ExeResult["status"] | undefined,
          ),
          ...(row.conclusion !== null && {
            conclusion: row.conclusion as ExeResult["status"],
          }),
        };
        if (summary.safeParse(item).success) entries.push(item);
        else issues.push({ runId: item.runId, reason: "unsupported-record" });
      }
      return { ...result, entries, ...(issues.length && { issues }) };
    },
  };
}
