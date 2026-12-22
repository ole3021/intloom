import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  exeIdSchema,
  completeExeSchema,
  exeQuerySchema,
  type AgentToolCall,
  type CompleteExe,
  type ExeCompletion,
  type ExeQuery,
  type ExeRecord,
} from "./contracts.ts";
import { jsonText } from "../persistence/json.ts";
import type { RunRecord } from "../runs/contracts.ts";
import {
  cursorPosition,
  cursorScope,
  page,
  type Page,
} from "../persistence/pagination.ts";

export function withToolCall(
  existing: ExeRecord,
  call: AgentToolCall,
): ExeRecord {
  const calls = [...(existing.toolCalls ?? [])];
  const position = calls.findIndex(
    (previous) => previous.callId === call.callId,
  );
  if (position === -1) calls.push(call);
  else calls[position] = call;
  return { ...existing, toolCalls: calls };
}

export function withCompletion(existing: ExeRecord, completion: ExeCompletion) {
  const toolCalls = existing.toolCalls?.map(
    (call): AgentToolCall =>
      call.status !== "running"
        ? call
        : { ...call, status: "interrupted", endedAt: completion.completedAt },
  );
  return { ...existing, ...(toolCalls && { toolCalls }), completion };
}

export function records(database: DatabaseSync, dataDir: string) {
  function get(exeId: string): ExeRecord | undefined {
    const row = database
      .prepare(
        "SELECT record FROM executions WHERE mode='run' AND execution_id = ?",
      )
      .get(exeId);
    return row ? (JSON.parse(row.record as string) as ExeRecord) : undefined;
  }

  return {
    get(exeId: string) {
      return get(exeIdSchema.parse(exeId));
    },
    recordToolCall(existing: ExeRecord, call: AgentToolCall) {
      if (existing.kind !== "agent" || existing.completion)
        throw new Error("Tool calls require an active Agent execution");
      const record = withToolCall(existing, call);
      database
        .prepare("UPDATE executions SET record = ? WHERE execution_id = ?")
        .run(JSON.stringify(record), existing.exeId);
    },
    prepareCreation(
      run: RunRecord,
      invocation: Pick<ExeRecord, "kind" | "input" | "metadata">,
    ) {
      return {
        ...invocation,
        ...(run.workflow?.stepPath && { stepPath: run.workflow.stepPath }),
        exeId: randomUUID(),
        mode: "run" as const,
        runId: run.runId,
        package: { name: run.loom.name, version: run.loom.version },
        createdAt: new Date().toISOString(),
      };
    },
    insert(record: ExeRecord) {
      database
        .prepare(
          `INSERT INTO executions
             (execution_id, mode, run_id, loom_id, version, status, record)
             VALUES (?, 'run', ?, ?, ?, 'recorded', ?)`,
        )
        .run(
          record.exeId,
          record.runId,
          record.package.name,
          record.package.version,
          JSON.stringify(record),
        );
    },
    prepareCompletion(exeId: string, raw: CompleteExe) {
      exeIdSchema.parse(exeId);
      const input = completeExeSchema.parse(raw);
      const completion: ExeCompletion = {
        result: input.result,
        completedAt: new Date().toISOString(),
        ...(input.agent === undefined ? {} : { agent: input.agent }),
        ...(input.value === undefined
          ? {}
          : { value: JSON.parse(jsonText(input.value)) }),
      };
      const existing = get(exeId);
      if (!existing) throw new Error("Execution does not exist");
      if (existing.completion)
        throw new Error("Execution is already completed");
      const record = withCompletion(existing, completion);
      return { existing, record };
    },
    finish(record: ExeRecord & { completion: ExeCompletion }) {
      const { exeId, completion } = record;
      database
        .prepare(
          "UPDATE executions SET status = ?, record = ? WHERE execution_id = ?",
        )
        .run(completion.result.status, JSON.stringify(record), exeId);
    },
    list(raw: ExeQuery = {}): Page<ExeRecord> {
      const { limit, cursor, loomId, status, runId, mode } =
        exeQuerySchema.parse(raw);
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
           AND (? IS NULL OR run_id = ?) AND mode = 'run'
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
          limit + 1,
        );
      const result = page(rows, limit, scope, (row) => row.position as number);
      return {
        ...result,
        entries: result.entries.map(
          (row) => JSON.parse(row.record as string) as ExeRecord,
        ),
      };
    },
  };
}
