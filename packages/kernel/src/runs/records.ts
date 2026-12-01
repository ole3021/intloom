import { EventEmitter } from "node:events";
import type { DatabaseSync } from "node:sqlite";
import { loomDataKey } from "../paths.ts";
import type { LoomBinding } from "../installations/contracts.ts";
import type { records } from "../executions/records.ts";
import type {
  CompleteExecution,
  CreateExecution,
  ExecutionResult,
  AgentToolCall,
  ExecutionRecord,
} from "../executions/contracts.ts";
import { readJournal } from "./journal.ts";
import { recordStateChange } from "./state.ts";
import { projectRun, type JournalMaterial } from "./projection.ts";
import { transaction } from "../persistence/database.ts";
import {
  cursorPosition,
  cursorScope,
  page,
  type Page,
  type PageOptions,
} from "../persistence/pagination.ts";
import {
  runIdSchema,
  runQuerySchema,
  type InputResources,
  type JournalDetail,
  type BoundaryEntry,
  type AgentReceiptEntry,
  type RunEvent,
  type RunEventInput,
  type RunInteraction,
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
    journal?: JournalDetail<number | "self">,
    material?: JournalMaterial,
  ) {
    database
      .prepare(
        "INSERT INTO run_events (run_id, record, material) VALUES (?, ?, ?)",
      )
      .run(
        runId,
        JSON.stringify({ ...event, at, runId, journal }),
        material ? JSON.stringify(material) : null,
      );
  }
  function stepAttempt(runId: string, name: string): number | undefined {
    const start = database
      .prepare(
        `SELECT sequence, json_extract(record, '$.journal.attempt') AS attempt FROM run_events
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
    material: JournalMaterial = {},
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
      event.type === "execution" || event.type === "agent-receipt"
        ? event.data.executionId
        : undefined,
    );
    return record;
  }
  function executionLink(runId: string, executionId: string): JournalDetail {
    const created = database
      .prepare(`SELECT json_extract(record,'$.journal.attempt') AS attempt FROM run_events
      WHERE run_id=? AND json_extract(record,'$.type')='execution' AND json_extract(record,'$.data.action')='created'
      AND json_extract(record,'$.data.executionId')=? ORDER BY sequence DESC LIMIT 1`)
      .get(runId, executionId);
    return {
      executionId,
      ...(typeof created?.attempt === "number" && { attempt: created.attempt }),
    };
  }
  function writeUpdate(
    existing: RunRecord,
    event: RunEventInput,
    material?: JournalMaterial,
    journal?: JournalDetail<number | "self">,
  ) {
    const { runId } = existing;
    if (existing.phase === "finished")
      throw new Error("Run is already finished");
    if (event.type === "step") {
      const attempt =
        event.data.action === "started"
          ? "self"
          : stepAttempt(runId, event.data.name);
      if (attempt !== undefined) journal = { attempt };
    }
    const at = new Date().toISOString();
    append(runId, event, at, journal, material);
    return saveProjection(existing, event, at, material);
  }
  function update(
    runId: string,
    event: RunEventInput,
    material?: JournalMaterial,
    journal?: JournalDetail,
  ) {
    const record = transaction(database, () =>
      writeUpdate(requireRun(runId), event, material, journal),
    );
    changes.emit(runId);
    return record;
  }
  function executionRun(exe: ExecutionRecord, expected?: string) {
    if (expected && (exe.mode !== "run" || exe.runId !== expected))
      throw new Error("Execution belongs to another Run");
    if (exe.mode === "chat") return;
    const run = expected ? requireRun(expected) : get(exe.runId);
    if (run?.phase === "finished") throw new Error("Run is already finished");
    return exe.mode === "run" ? run : undefined;
  }
  return {
    get,
    require: requireRun,
    update,
    stopCurrentStep(runId: string, result: ExecutionResult) {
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
                json_extract(record, '$.journal.cancellationReason') AS reason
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
        const run = requireRun(runId);
        if (run.phase === "finished")
          throw new Error("Run is already finished");
        const step = run.workflow?.current;
        const attempt =
          step === undefined ? undefined : stepAttempt(runId, step);
        const journal = {
          internalOnly: true as const,
          ...(attempt === undefined ? {} : { attempt }),
        };
        const at = new Date().toISOString();
        append(runId, event, at, journal);
        if (event.type === "agent-receipt") saveProjection(run, event, at);
      });
      if (event.type === "agent-receipt") changes.emit(runId);
    },
    createExecution(
      input: CreateExecution,
      paths?: InputResources,
      scheduled = true,
    ) {
      const execution = transaction(database, () => {
        const exe = executions.prepareCreation(input);
        const run = executionRun(
          exe,
          scheduled && "runId" in input ? input.runId : undefined,
        );
        if (!run) {
          executions.insert(exe);
          return exe;
        }
        const { runId } = run;
        const name = scheduled ? run.workflow?.current : undefined;
        const attempt =
          name === undefined ? undefined : stepAttempt(runId, name);
        const material: JournalMaterial = {
          createdExecution: exe,
          ...(scheduled &&
            run.entryKind !== "workflow" && {
              entryExecutionId: exe.executionId,
            }),
          ...(paths && { inputResources: paths }),
        };
        const event = {
          type: "execution",
          data: { executionId: exe.executionId, action: "created" },
        } as const;
        append(
          runId,
          event,
          exe.createdAt,
          {
            ...(attempt !== undefined && { attempt }),
            ...(!scheduled && { internalOnly: true }),
          },
          material,
        );
        executions.insert(exe);
        saveProjection(run, event, exe.createdAt, material);
        return exe;
      });
      if (execution.mode === "run") changes.emit(execution.runId);
      return execution;
    },
    completeExecution(
      runId: string | undefined,
      executionId: string,
      completion: CompleteExecution,
      internalOnly = false,
    ) {
      const completed = transaction(database, () => {
        const { existing, record: exe } = executions.prepareCompletion(
          executionId,
          completion,
        );
        const run = executionRun(exe, runId);
        if (!run) {
          executions.finish(existing, exe);
          return exe;
        }
        const detail = {
          ...executionLink(run.runId, executionId),
          ...(internalOnly && { internalOnly: true as const }),
        };
        const event = {
          type: "execution",
          data: { executionId, action: "completed" },
        } as const;
        const at = exe.completion.completedAt;
        append(run.runId, event, at, detail, { completion: exe.completion });
        executions.finish(existing, exe);
        saveProjection(run, event, at);
        return exe;
      });
      if (completed.mode === "run") changes.emit(completed.runId);
      return completed;
    },
    recordToolCall(executionId: string, call: AgentToolCall) {
      transaction(database, () => {
        const exe = executions.get(executionId);
        if (exe?.mode !== "run")
          throw new Error("Tool call requires a Run execution");
        executionRun(exe, exe.runId);
        append(
          exe.runId,
          { type: "tool-call", data: { executionId, call } },
          call.status === "running" ? call.startedAt : call.endedAt,
          { ...executionLink(exe.runId, executionId), internalOnly: true },
        );
        executions.recordToolCall(executionId, call);
      });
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
        append(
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
        return saveProjection(run, event, at, { owner });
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
    interaction(runId: string, interaction: RunInteraction) {
      return update(
        runId,
        { type: "interaction", data: interaction },
        undefined,
        executionLink(runId, interaction.executionId),
      );
    },
    storage(
      runId: string,
      executionId: string,
      file: RunRecord["files"][number],
    ) {
      return update(
        runId,
        { type: "storage", data: file },
        undefined,
        executionLink(runId, executionId),
      );
    },
    answer(
      runId: string,
      data: Extract<RunEventInput, { type: "answer" }>["data"],
    ) {
      transaction(database, () => {
        const run = requireRun(runId);
        const { id, result, answer } = data;
        const current = run.interactions.find((item) => item.id === id);
        if (
          run.phase !== "running" ||
          !current ||
          (current.status !== "pending" && current.status !== "deferred")
        )
          throw new Error(`No pending interaction '${id}'`);
        if (
          result.status === "pending" &&
          (current.kind !== "question" || result.interaction.id !== id)
        )
          throw new Error(
            "Submission result does not match the pending question",
          );
        const at = new Date().toISOString();
        const interaction: RunInteraction =
          result.status === "pending"
            ? { ...current, ...result.interaction, updatedAt: at }
            : {
                ...current,
                updatedAt: at,
                status:
                  typeof answer === "object" && answer.status === "skipped"
                    ? "skipped"
                    : "answered",
              };
        const link = executionLink(runId, current.executionId);
        const event = { type: "interaction", data: interaction } as const;
        append(runId, event, at, link);
        append(runId, { type: "answer", data }, at, link);
        saveProjection(run, event, at);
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
            conclusion: row.conclusion as ExecutionResult["status"],
          }),
        })),
      };
    },
    journal(runId: string, raw: PageOptions = {}) {
      requireRun(runId);
      return readJournal(database, dataDir, runId, raw, "journal");
    },
    events(runId: string, raw: PageOptions = {}): Page<RunEvent> {
      requireRun(runId);
      return readJournal(database, dataDir, runId, raw, "run-events");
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
          append(run.runId, event, interruption.detectedAt);
          saveProjection(run, event, interruption.detectedAt);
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
