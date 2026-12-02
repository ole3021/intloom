import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { compiledLoomSchema } from "@intloom/loom-sdk/framework";
import type { DatabaseSync } from "node:sqlite";
import { loomDataKey } from "../paths.ts";
import type { LoomBinding } from "../installations/contracts.ts";
import type { records } from "../executions/records.ts";
import type {
  CompleteExe,
  ExeResult,
  AgentToolCall,
  ExeRecord,
} from "../executions/contracts.ts";
import { recordStateChange } from "./state/projection.ts";
import { projectRun, type HistoryMaterial } from "./projection.ts";
import { transaction } from "../persistence/database.ts";
import {
  cursorPosition,
  cursorScope,
  page,
  type Page,
} from "../persistence/pagination.ts";
import {
  runIdSchema,
  runQuerySchema,
  type InputResources,
  type HistoryLinks,
  type BoundaryEntry,
  type AgentReceiptEntry,
  type RunEventInput,
  type Question,
  type RunQuery,
  type RunRecord,
  type RuntimeOwner,
  type RunFact,
  type RunSummary,
} from "./contracts.ts";

export function runRecords(
  database: DatabaseSync,
  dataDir: string,
  executions: ReturnType<typeof records>,
) {
  const changes = new EventEmitter();
  changes.setMaxListeners(0);
  function get(runId: string): RunRecord | undefined {
    const row = database
      .prepare("SELECT record FROM runs WHERE run_id = ?")
      .get(runIdSchema.parse(runId));
    return row ? (JSON.parse(row.record as string) as RunRecord) : undefined;
  }
  function requireRun(runId: string): RunRecord {
    const run = get(runId);
    if (!run) throw new Error(`Run does not exist: ${runId}`);
    return run;
  }
  function append(
    runId: string,
    event: RunFact,
    at: string,
    history?: HistoryLinks<number | "self">,
    material?: HistoryMaterial,
  ) {
    const inserted = database
      .prepare(
        "INSERT INTO run_events (run_id, record, material) VALUES (?, ?, ?)",
      )
      .run(
        runId,
        JSON.stringify({ ...event, at, runId, history }),
        material ? JSON.stringify(material) : null,
      );
    return Number(inserted.lastInsertRowid);
  }
  function stepAttempt(runId: string, name: string): number | undefined {
    const start = database
      .prepare(
        `SELECT sequence, json_extract(record, '$.history.attempt') AS attempt FROM run_events
       WHERE run_id = ? AND json_extract(record, '$.type') = 'step'
       AND json_extract(record, '$.data.action') = 'started'
       AND json_extract(record, '$.data.name') = ? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(runId, name);
    return start?.attempt === "self" ? Number(start.sequence) : undefined;
  }
  function saveProjection(
    existing: RunRecord,
    event: RunFact,
    at: string,
    historyId: number,
    material: HistoryMaterial = {},
  ) {
    const record = projectRun(existing, event, at, material);
    const { runId } = record;
    if (record !== existing)
      database
        .prepare("UPDATE runs SET phase = ?, record = ? WHERE run_id = ?")
        .run(record.phase, JSON.stringify(record), runId);
    recordStateChange(
      database,
      existing,
      record,
      historyId,
      event.type === "exe" || event.type === "agent-receipt"
        ? event.data.exeId
        : undefined,
    );
    return record;
  }
  function exeLink(runId: string, exeId: string): HistoryLinks {
    const created = database
      .prepare(`SELECT json_extract(record,'$.history.attempt') AS attempt FROM run_events
      WHERE run_id=? AND json_extract(record,'$.type')='exe' AND json_extract(record,'$.data.action')='created'
      AND json_extract(record,'$.data.exeId')=? ORDER BY sequence DESC LIMIT 1`)
      .get(runId, exeId);
    return {
      exeId,
      ...(typeof created?.attempt === "number" && { attempt: created.attempt }),
    };
  }
  function writeUpdate(
    existing: RunRecord,
    event: RunEventInput,
    material?: HistoryMaterial,
    history?: HistoryLinks<number | "self">,
  ) {
    const { runId } = existing;
    if (existing.phase === "finished")
      throw new Error("Run is already finished");
    if (event.type === "step") {
      const attempt =
        event.data.action === "started"
          ? "self"
          : stepAttempt(runId, event.data.name);
      if (attempt !== undefined) history = { attempt };
    }
    const at = new Date().toISOString();
    const historyId = append(runId, event, at, history, material);
    return saveProjection(existing, event, at, historyId, material);
  }
  function update(
    runId: string,
    event: RunEventInput,
    material?: HistoryMaterial,
    history?: HistoryLinks,
  ) {
    const record = transaction(database, () =>
      writeUpdate(requireRun(runId), event, material, history),
    );
    changes.emit(runId);
    return record;
  }
  function unfinishedRun(runId: string) {
    const run = requireRun(runId);
    if (run.phase === "finished") throw new Error("Run is already finished");
    return run;
  }
  return {
    get,
    require: requireRun,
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
      const { directory, packagePath, manifest } = JSON.parse(
        String(row.record),
      );
      const parsed = compiledLoomSchema.safeParse(manifest);
      if (
        parsed.success &&
        typeof directory === "string" &&
        typeof packagePath === "string" &&
        resolve(directory, packagePath) === run.loom.directory &&
        parsed.data.entry.kind === "code" &&
        parsed.data.package.name === run.loom.name &&
        parsed.data.package.version === run.loom.version &&
        parsed.data.schemaVersion === run.loom.schemaVersion
      )
        return parsed.data.output ?? {};
    },
    update,
    stopCurrentStep(runId: string, result: ExeResult) {
      const stopped = transaction(database, () => {
        const run = requireRun(runId);
        const name = run.workflow?.current;
        if (!name) return false;
        const last = database
          .prepare(
            `SELECT json_extract(record, '$.data.action') AS action FROM run_events
            WHERE run_id = ? AND json_extract(record, '$.type') = 'step'
              AND json_extract(record, '$.data.name') = ? ORDER BY sequence DESC LIMIT 1`,
          )
          .get(runId, name);
        if (last?.action === "stopped") return false;
        writeUpdate(run, {
          type: "step",
          data: { name, action: "stopped", result },
        });
        return true;
      });
      if (stopped) changes.emit(runId);
    },
    cancellationReason(run: RunRecord): string | undefined {
      const decision = database
        .prepare(
          `SELECT json_extract(record, '$.data.phase') AS phase,
                json_extract(record, '$.history.cancellationReason') AS reason
           FROM run_events WHERE run_id = ? AND json_extract(record, '$.type') = 'phase'
            AND json_extract(record, '$.data.phase') IN ('cancelling', 'preparing')
          ORDER BY sequence DESC LIMIT 1`,
        )
        .get(run.runId);
      if (decision?.phase === "cancelling")
        return typeof decision.reason === "string"
          ? decision.reason
          : "Run cancelled";
      if (
        run.phase === "cancelling" ||
        run.interruption?.phase === "cancelling"
      )
        return "Run cancelled";
    },
    recordFact(runId: string, event: BoundaryEntry | AgentReceiptEntry) {
      transaction(database, () => {
        const run = unfinishedRun(runId);
        const step = run.workflow?.current;
        const attempt =
          step === undefined ? undefined : stepAttempt(runId, step);
        const history = attempt === undefined ? undefined : { attempt };
        const at = new Date().toISOString();
        const historyId = append(runId, event, at, history);
        if (event.type === "agent-receipt")
          saveProjection(run, event, at, historyId);
      });
      changes.emit(runId);
    },
    createExe(
      runId: string,
      invocation: Pick<ExeRecord, "kind" | "input" | "metadata">,
      paths?: InputResources,
    ) {
      const exeRecord = transaction(database, () => {
        const run = unfinishedRun(runId);
        const exe = executions.prepareCreation(run, invocation);
        const name = run.workflow?.current;
        const attempt =
          name === undefined ? undefined : stepAttempt(runId, name);
        const material: HistoryMaterial = {
          createdExe: exe,
          ...(run.entryKind !== "workflow" && { entryExeId: exe.exeId }),
          ...(paths && { inputResources: paths }),
        };
        const event = {
          type: "exe",
          data: { exeId: exe.exeId, action: "created" },
        } as const;
        const historyId = append(
          runId,
          event,
          exe.createdAt,
          attempt === undefined ? undefined : { attempt },
          material,
        );
        executions.insert(exe);
        saveProjection(run, event, exe.createdAt, historyId, material);
        return exe;
      });
      changes.emit(runId);
      return exeRecord;
    },
    completeExe(runId: string, exeId: string, completion: CompleteExe) {
      const completed = transaction(database, () => {
        const run = unfinishedRun(runId);
        const { existing, record: exe } = executions.prepareCompletion(
          exeId,
          completion,
        );
        if (exe.mode !== "run" || exe.runId !== runId)
          throw new Error("Execution belongs to another Run");
        const detail = exeLink(run.runId, exeId);
        for (const [index, call] of (exe.toolCalls ?? []).entries()) {
          if (
            call.status === "interrupted" &&
            existing.toolCalls?.[index]?.status === "running"
          )
            append(
              runId,
              { type: "tool-call", data: { exeId, call } },
              call.endedAt,
              detail,
            );
        }
        const event = {
          type: "exe",
          data: { exeId, action: "completed" },
        } as const;
        const at = exe.completion.completedAt;
        const historyId = append(run.runId, event, at, detail, {
          completion: exe.completion,
        });
        executions.finish(existing, exe);
        saveProjection(run, event, at, historyId);
        return exe;
      });
      changes.emit(runId);
      return completed;
    },
    recordToolCall(exeId: string, call: AgentToolCall) {
      const runId = transaction(database, () => {
        const exe = executions.get(exeId);
        if (exe?.mode !== "run")
          throw new Error("Tool call requires a Run execution");
        unfinishedRun(exe.runId);
        append(
          exe.runId,
          { type: "tool-call", data: { exeId, call } },
          call.status === "running" ? call.startedAt : call.endedAt,
          exeLink(exe.runId, exeId),
        );
        executions.recordToolCall(exeId, call);
        return exe.runId;
      });
      changes.emit(runId);
    },
    sharedWorkDir(path: string, loom: LoomBinding) {
      const identity = loomDataKey(loom);
      const rows = database
        .prepare(
          "SELECT record FROM runs WHERE json_extract(record, '$.workDir') = ?",
        )
        .all(path);
      return [
        ...new Set(
          rows.flatMap(({ record }) => {
            const other = (JSON.parse(record as string) as RunRecord).loom;
            return loomDataKey(other) === identity ? [] : [other.name];
          }),
        ),
      ];
    },
    restart(runId: string, owner: RuntimeOwner) {
      const record = transaction(database, () => {
        const run = requireRun(runId);
        const { result, workflow } = run;
        if (
          run.entryKind !== "workflow" ||
          run.phase !== "finished" ||
          result?.execution.status !== "failed" ||
          !workflow?.next
        )
          throw new Error("This Run has no failed Workflow Step to continue");
        const from = workflow.current ?? workflow.previous;
        const attempt =
          from === undefined ? undefined : stepAttempt(runId, from);
        const at = new Date().toISOString();
        const event = { type: "phase", data: { phase: "preparing" } } as const;
        const historyId = append(
          runId,
          event,
          at,
          {
            continuation: {
              reason: run.interruption ? "interruption" : "failure",
              ...(from !== undefined && {
                from: { name: from, ...(attempt !== undefined && { attempt }) },
              }),
              target: workflow.next,
            },
          },
          { owner },
        );
        return saveProjection(run, event, at, historyId, { owner });
      });
      changes.emit(runId);
      return record;
    },
    create(record: RunRecord) {
      transaction(database, () => {
        // The creation fact precedes its RUN row; enforce the foreign key at commit.
        database.exec("PRAGMA defer_foreign_keys = ON");
        append(
          record.runId,
          { type: "created", data: record },
          record.createdAt,
        );
        database
          .prepare(
            "INSERT INTO runs (run_id, loom_id, phase, record) VALUES (?, ?, ?, ?)",
          )
          .run(
            record.runId,
            record.loom.name,
            record.phase,
            JSON.stringify(record),
          );
      });
      changes.emit(record.runId);
      return record;
    },
    question(runId: string, question: Question) {
      return update(
        runId,
        { type: "question", data: question },
        undefined,
        exeLink(runId, question.exeId),
      );
    },
    storage(runId: string, exeId: string, file: RunRecord["files"][number]) {
      return update(
        runId,
        { type: "storage", data: file },
        undefined,
        exeLink(runId, exeId),
      );
    },
    answer(
      runId: string,
      data: Extract<RunEventInput, { type: "answer" }>["data"],
    ) {
      transaction(database, () => {
        const run = requireRun(runId);
        const { questionId, result, answer } = data;
        const current = run.questions.find(
          (item) => item.questionId === questionId,
        );
        if (
          run.phase !== "running" ||
          !current ||
          (current.status !== "pending" && current.status !== "deferred")
        )
          throw new Error(`No pending question '${questionId}'`);
        if (
          result.status === "pending" &&
          result.question.questionId !== questionId
        )
          throw new Error(
            "Submission result does not match the pending question",
          );
        const at = new Date().toISOString();
        const question: Question =
          result.status === "pending"
            ? { ...current, ...result.question, updatedAt: at }
            : {
                ...current,
                updatedAt: at,
                status:
                  typeof answer === "object" && answer.status === "skipped"
                    ? "skipped"
                    : "answered",
              };
        const link = exeLink(runId, current.exeId);
        const event = { type: "question", data: question } as const;
        const historyId = append(runId, event, at, link);
        saveProjection(run, event, at, historyId);
        append(runId, { type: "answer", data }, at, link);
      });
      changes.emit(runId);
    },
    list(raw: RunQuery = {}): Page<RunSummary> {
      const { cursor, limit, loomId, phase } = runQuerySchema.parse(raw);
      const scope = cursorScope([dataDir, "runs", loomId, phase]);
      const position = cursorPosition(cursor, scope) ?? 0;
      if (typeof position !== "number")
        throw new Error("Invalid Run cursor position");
      const rows = database
        .prepare(`SELECT position, run_id, phase, json_extract(record,'$.loom') AS loom,
          json_extract(record,'$.entryKind') AS entryKind,json_extract(record,'$.createdAt') AS createdAt,
          json_extract(record,'$.updatedAt') AS updatedAt,json_extract(record,'$.result.execution.status') AS conclusion
          FROM runs WHERE position > ?
        AND (? IS NULL OR loom_id = ?) AND (? IS NULL OR phase = ?) ORDER BY position LIMIT ?`)
        .all(
          position,
          loomId ?? null,
          loomId ?? null,
          phase ?? null,
          phase ?? null,
          limit + 1,
        );
      const result = page(rows, limit, scope, (row) => row.position as number);
      return {
        ...result,
        entries: result.entries.map((row) => ({
          runId: row.run_id as string,
          loom: JSON.parse(row.loom as string) as LoomBinding,
          entryKind: row.entryKind as RunRecord["entryKind"],
          phase: row.phase as RunRecord["phase"],
          createdAt: row.createdAt as string,
          updatedAt: row.updatedAt as string,
          ...(row.conclusion !== null && {
            conclusion: row.conclusion as ExeResult["status"],
          }),
        })),
      };
    },
    subscribe(runId: string, listener: () => void) {
      changes.on(runId, listener);
      return () => {
        changes.off(runId, listener);
      };
    },
    claim(owner: RuntimeOwner) {
      transaction(database, () => {
        const row = database
          .prepare("SELECT record FROM runtime_owner WHERE singleton = 1")
          .get();
        if (row) {
          const previous = JSON.parse(row.record as string) as RuntimeOwner;
          let alive = true;
          try {
            process.kill(previous.pid, 0);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
            alive = false;
          }
          if (alive)
            throw new Error(
              `A runtime already owns this dataDir (pid ${previous.pid})`,
            );
        }
        database
          .prepare(
            "INSERT OR REPLACE INTO runtime_owner (singleton, record) VALUES (1, ?)",
          )
          .run(JSON.stringify(owner));
        const rows = database
          .prepare("SELECT record FROM runs WHERE phase != 'finished'")
          .all();
        for (const row of rows) {
          const run = JSON.parse(row.record as string) as RunRecord;
          if (run.interruption) continue;
          const interruption = {
            detectedAt: new Date().toISOString(),
            phase: run.phase,
            reason: "Scheduling host exited before finalization",
          };
          const event = { type: "interrupted", data: interruption } as const;
          const historyId = append(run.runId, event, interruption.detectedAt);
          saveProjection(run, event, interruption.detectedAt, historyId);
        }
      });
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

export type RunRecords = ReturnType<typeof runRecords>;
