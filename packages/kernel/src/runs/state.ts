import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { AgentFacts, ExecutionResult } from "../executions/contracts.ts";
import type { RunRecord } from "./contracts.ts";
import {
  summarizeExecutions,
  type RunExecutionState,
  type RunState,
  type RunStateChange,
  type RunStateFields,
} from "./state-view.ts";

function executionStates(database: DatabaseSync, runId: string, id?: string) {
  const params = id === undefined ? [runId] : [runId, id];
  const receipts = new Map<string, AgentFacts>();
  for (const row of database
    .prepare(
      `SELECT json_extract(record, '$.data') AS receipt FROM run_events
     WHERE run_id = ? AND json_extract(record, '$.type') = 'agent-receipt'
     ${id === undefined ? "" : "AND json_extract(record, '$.data.executionId') = ?"} ORDER BY sequence`,
    )
    .iterate(...params)) {
    const receipt = JSON.parse(row.receipt as string) as {
      executionId: string;
      facts: AgentFacts;
    };
    receipts.set(receipt.executionId, receipt.facts);
  }
  const executions: RunExecutionState[] = [];
  for (const row of database
    .prepare(
      `SELECT execution_id, json_extract(record, '$.kind') AS kind,
      json_extract(record, '$.createdAt') AS createdAt,
      json_extract(record, '$.completion.completedAt') AS completedAt,
      json_extract(record, '$.completion.result') AS result,
      json_extract(record, '$.completion.agent') AS agent
     FROM executions WHERE run_id = ? AND mode = 'run' ${id === undefined ? "" : "AND execution_id = ?"} ORDER BY position`,
    )
    .iterate(...params)) {
    const executionId = row.execution_id as string;
    const kind = row.kind as RunExecutionState["kind"];
    const facts =
      receipts.get(executionId) ??
      (row.agent === null
        ? undefined
        : (JSON.parse(row.agent as string) as AgentFacts));
    executions.push({
      executionId,
      kind,
      ...(facts?.usage && { usage: facts.usage }),
      createdAt: row.createdAt as string,
      ...(row.completedAt === null
        ? {}
        : {
            completedAt: row.completedAt as string,
            result: JSON.parse(row.result as string) as ExecutionResult,
          }),
    });
  }
  return executions;
}

function stateFields(run: RunRecord): RunStateFields {
  const { workflow, result } = run;
  return {
    phase: run.phase,
    updatedAt: run.updatedAt,
    ...(result && {
      elapsedMs: Date.parse(run.updatedAt) - Date.parse(run.createdAt),
    }),
    ...(workflow && {
      workflow: {
        ...(workflow.previous !== undefined && { previous: workflow.previous }),
        ...(workflow.current !== undefined && { current: workflow.current }),
        next: workflow.next,
      },
    }),
    interactions: run.interactions.filter(
      ({ status }) => status === "pending" || status === "deferred",
    ),
    ...(run.interruption && { interruption: run.interruption }),
    cleanupFailures: run.cleanupFailures,
    files: run.files,
    resultReady: result !== undefined,
    ...(result && {
      conclusion: result.execution,
      outputStatus: result.outputs.status,
    }),
  };
}

export function readRunState(database: DatabaseSync, run: RunRecord): RunState {
  return projectRunState(run, executionStates(database, run.runId));
}

export function projectRunState(
  run: RunRecord,
  executions: readonly RunExecutionState[],
): RunState {
  return {
    runId: run.runId,
    entryKind: run.entryKind,
    loom: run.loom,
    createdAt: run.createdAt,
    ...stateFields(run),
    ...summarizeExecutions(executions),
  };
}

// The caller commits this change together with the records it describes.
export function recordStateChange(
  database: DatabaseSync,
  before: RunRecord,
  after: RunRecord,
  executionId?: string,
) {
  const set: Partial<RunStateFields> = {};
  const removed: RunStateChange["removed"][number][] = [];
  if (before !== after) {
    const previous = stateFields(before);
    const current = stateFields(after);
    for (const [key, value] of Object.entries(current)) {
      if (!isDeepStrictEqual(previous[key as keyof RunStateFields], value))
        Object.assign(set, { [key]: value });
    }
    for (const key of [
      "workflow",
      "elapsedMs",
      "conclusion",
      "outputStatus",
      "interruption",
    ] as const)
      if (key in previous && !(key in current)) removed.push(key);
  }
  const execution =
    executionId === undefined
      ? undefined
      : executionStates(database, after.runId, executionId)[0];
  if (!execution && !removed.length && !Object.keys(set).length) return;
  database
    .prepare(`INSERT INTO run_state_updates (run_id, revision, change)
    SELECT ?, COALESCE(MAX(revision), 0) + 1, ? FROM run_state_updates WHERE run_id = ?`)
    .run(
      after.runId,
      JSON.stringify({
        set,
        removed,
        ...(execution && { execution }),
      } satisfies RunStateChange),
      after.runId,
    );
}
