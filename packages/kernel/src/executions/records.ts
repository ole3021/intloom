import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  executionIdSchema,
  createExecutionSchema,
  completeExecutionSchema,
  executionQuerySchema,
  executionAssociationSchema,
  type AgentToolCall,
  type CompleteExecution,
  type CreateExecution,
  type ExecutionCompletion,
  type ExecutionEvent,
  type ExecutionQuery,
  type ExecutionRecord,
} from "./contracts.ts";
import { jsonText } from "../persistence/json.ts";
import type { RunRecord } from "../runs/contracts.ts";
import {
  cursorPosition,
  cursorScope,
  page,
  pageOptionsSchema,
  type Page,
  type PageOptions,
} from "../persistence/pagination.ts";

export function withToolCall(
  existing: ExecutionRecord,
  call: AgentToolCall,
): ExecutionRecord {
  const calls = [...(existing.toolCalls ?? [])];
  const position = calls.findIndex(
    (previous) => previous.callId === call.callId,
  );
  if (position === -1) calls.push(call);
  else calls[position] = call;
  return { ...existing, toolCalls: calls };
}

export function withCompletion(
  existing: ExecutionRecord,
  completion: ExecutionCompletion,
) {
  const toolCalls = existing.toolCalls?.map(
    (call): AgentToolCall =>
      call.status !== "running"
        ? call
        : { ...call, status: "interrupted", endedAt: completion.completedAt },
  );
  return { ...existing, ...(toolCalls && { toolCalls }), completion };
}

export function records(database: DatabaseSync, dataDir: string) {
  function get(executionId: string): ExecutionRecord | undefined {
    const row = database
      .prepare("SELECT record FROM executions WHERE execution_id = ?")
      .get(executionId);
    return row
      ? (JSON.parse(row.record as string) as ExecutionRecord)
      : undefined;
  }

  function appendToolCall(executionId: string, call: AgentToolCall) {
    database
      .prepare("INSERT INTO events (execution_id, record) VALUES (?, ?)")
      .run(
        executionId,
        JSON.stringify({
          type: "tool-call",
          executionId,
          at: call.status === "running" ? call.startedAt : call.endedAt,
          data: call,
        }),
      );
  }

  return {
    get(executionId: string) {
      return get(executionIdSchema.parse(executionId));
    },
    recordToolCall(executionId: string, call: AgentToolCall) {
      const existing = get(executionId);
      if (existing?.kind !== "agent" || existing.completion)
        throw new Error("Tool calls require an active Agent execution");
      const record = withToolCall(existing, call);
      database
        .prepare("UPDATE executions SET record = ? WHERE execution_id = ?")
        .run(JSON.stringify(record), executionId);
      appendToolCall(executionId, call);
    },
    prepareCreation(raw: CreateExecution): ExecutionRecord {
      const input = createExecutionSchema.parse(raw);
      const value: Pick<ExecutionRecord, "input"> =
        input.input === undefined
          ? {}
          : { input: JSON.parse(jsonText(input.input)) };
      const installation = database
        .prepare(
          "SELECT record FROM installations WHERE name = ? AND version = ?",
        )
        .get(input.package.name, input.package.version);
      const association =
        "mode" in input && input.mode === "run"
          ? database
              .prepare("SELECT record FROM runs WHERE run_id = ?")
              .get(input.runId)
          : undefined;
      const bound =
        association &&
        (JSON.parse(association.record as string) as RunRecord).loom;
      if (
        bound &&
        (bound.name !== input.package.name ||
          bound.version !== input.package.version)
      )
        throw new Error("Execution must retain its Run's Loom binding");
      if (
        !installation &&
        bound?.source !== "local-build" &&
        bound?.source !== "npm-project" &&
        bound?.source !== "npm-global"
      )
        throw new Error("Execution requires a registered installation");
      const parent =
        input.parentId === undefined ? undefined : get(input.parentId);
      if (input.parentId !== undefined && !parent)
        throw new Error("Parent execution does not exist");
      if (
        parent &&
        (parent.package.name !== input.package.name ||
          parent.package.version !== input.package.version)
      )
        throw new Error(
          "Child execution must retain its parent's package binding",
        );
      const record: ExecutionRecord = {
        executionId: randomUUID(),
        ...executionAssociationSchema.parse(
          parent
            ? parent.mode === "chat"
              ? { mode: "chat" }
              : {
                  mode: parent.mode,
                  runId: parent.runId,
                  ...(parent.mode === "patch"
                    ? { patchId: parent.patchId }
                    : {}),
                }
            : "mode" in input
              ? {
                  mode: input.mode,
                  ...("runId" in input ? { runId: input.runId } : {}),
                  ...("patchId" in input ? { patchId: input.patchId } : {}),
                }
              : {},
        ),
        package: input.package,
        kind: input.kind,
        createdAt: new Date().toISOString(),
        ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
        ...(parent === undefined ? {} : { parentId: parent.executionId }),
        ...value,
      };
      return record;
    },
    insert(record: ExecutionRecord) {
      database
        .prepare(
          `INSERT INTO executions
             (execution_id, mode, run_id, parent_id, loom_id, version, status, record)
             VALUES (?, ?, ?, ?, ?, ?, 'recorded', ?)`,
        )
        .run(
          record.executionId,
          record.mode,
          record.mode === "chat" ? null : record.runId,
          record.parentId ?? null,
          record.package.name,
          record.package.version,
          JSON.stringify(record),
        );
      database
        .prepare("INSERT INTO events (execution_id, record) VALUES (?, ?)")
        .run(
          record.executionId,
          JSON.stringify({
            type: "recorded",
            executionId: record.executionId,
            at: record.createdAt,
            data: record,
          }),
        );
    },
    prepareCompletion(executionId: string, raw: CompleteExecution) {
      executionIdSchema.parse(executionId);
      const input = completeExecutionSchema.parse(raw);
      const completion: ExecutionCompletion = {
        result: input.result,
        completedAt: new Date().toISOString(),
        ...(input.agent === undefined ? {} : { agent: input.agent }),
        ...(input.value === undefined
          ? {}
          : { value: JSON.parse(jsonText(input.value)) }),
      };
      const existing = get(executionId);
      if (!existing) throw new Error("Execution does not exist");
      if (existing.completion)
        throw new Error("Execution is already completed");
      const record = withCompletion(existing, completion);
      return { existing, record };
    },
    finish(
      existing: ExecutionRecord,
      record: ExecutionRecord & { completion: ExecutionCompletion },
    ) {
      const { executionId, completion } = record;
      record.toolCalls?.forEach((call, index) => {
        if (existing.toolCalls?.[index]?.status === "running")
          appendToolCall(executionId, call);
      });
      database
        .prepare(
          "UPDATE executions SET status = ?, record = ? WHERE execution_id = ?",
        )
        .run(completion.result.status, JSON.stringify(record), executionId);
      database
        .prepare("INSERT INTO events (execution_id, record) VALUES (?, ?)")
        .run(
          executionId,
          JSON.stringify({
            type: "completed",
            executionId,
            at: completion.completedAt,
            data: completion,
          }),
        );
    },
    list(raw: ExecutionQuery = {}): Page<ExecutionRecord> {
      const { limit, cursor, loomId, status, runId, mode } =
        executionQuerySchema.parse(raw);
      const scope = cursorScope([
        dataDir,
        "executions",
        loomId,
        status,
        runId,
        ...(mode ? [mode] : []),
      ]);
      const position = cursorPosition(cursor, scope) ?? 0;
      if (typeof position !== "number")
        throw new Error("Invalid execution cursor position");
      const rows = database
        .prepare(
          `SELECT position, record FROM executions WHERE position > ?
           AND (? IS NULL OR loom_id = ?) AND (? IS NULL OR status = ?)
           AND (? IS NULL OR run_id = ?) AND (? IS NULL OR mode = ?)
           ORDER BY position LIMIT ?`,
        )
        .all(
          position,
          loomId ?? null,
          loomId ?? null,
          status ?? null,
          status ?? null,
          runId ?? null,
          runId ?? null,
          mode ?? null,
          mode ?? null,
          limit + 1,
        );
      const result = page(rows, limit, scope, (row) => row.position as number);
      return {
        ...result,
        entries: result.entries.map(
          (row) => JSON.parse(row.record as string) as ExecutionRecord,
        ),
      };
    },
    events(executionId: string, raw: PageOptions = {}): Page<ExecutionEvent> {
      executionIdSchema.parse(executionId);
      const { limit, cursor } = pageOptionsSchema.parse(raw);
      const scope = cursorScope([dataDir, "events", executionId]);
      const position = cursorPosition(cursor, scope) ?? 0;
      if (typeof position !== "number")
        throw new Error("Invalid event cursor position");
      const rows = database
        .prepare(
          `SELECT sequence, record FROM events
           WHERE execution_id = ? AND sequence > ? ORDER BY sequence LIMIT ?`,
        )
        .all(executionId, position, limit + 1)
        .map(
          (row) =>
            ({
              ...(JSON.parse(row.record as string) as Omit<
                ExecutionEvent,
                "sequence"
              >),
              sequence: row.sequence as number,
            }) as ExecutionEvent,
        );
      return page(rows, limit, scope, (row) => row.sequence);
    },
  };
}
