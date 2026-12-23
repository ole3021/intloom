import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import type {
  AgentFacts,
  ExecutionConclusion,
} from "../../executions/contracts.ts";
import {
  activeLoop,
  resumeReason,
  type RunFact,
  type RunRecord,
} from "../contracts.ts";
import { runStatus } from "../outcome.ts";
import type {
  ExecutionState,
  RunState,
  RunStateChange,
  RunStateFields,
} from "../../protocol/event.ts";

import { summarizeExecutions } from "../../protocol/event.ts";

function executionStates(database: DatabaseSync, runId: string, only?: string) {
  const executions: ExecutionState[] = [];
  for (const row of database
    .prepare(
      `SELECT e.execution_id, json_extract(e.record, '$.kind') AS kind,
       json_extract(e.record, '$.createdAt') AS createdAt,
       json_extract(e.record, '$.stepPath') AS stepPath,
      json_extract(e.record, '$.completion.completedAt') AS completedAt,
      json_extract(e.record, '$.completion.result') AS result,
      json_array_length(e.record,'$.toolCalls') AS tools,
      COALESCE(e.agent,json_extract(e.record, '$.completion.agent')) AS agent
     FROM executions e WHERE e.run_id = ? AND e.mode = 'run'
     ${only === undefined ? "" : "AND e.execution_id=?"} ORDER BY e.position`,
    )
    .iterate(runId, ...(only === undefined ? [] : [only]))) {
    const facts =
      row.agent === null
        ? undefined
        : (JSON.parse(row.agent as string) as AgentFacts);
    executions.push({
      executionId: row.execution_id as string,
      kind: row.kind as ExecutionState["kind"],
      ...(row.stepPath && { stepPath: JSON.parse(String(row.stepPath)) }),
      ...(facts?.usage && { usage: facts.usage }),
      ...(facts?.metrics && { metrics: facts.metrics }),
      ...(row.tools && { toolCalls: Number(row.tools) }),
      createdAt: row.createdAt as string,
      ...(row.completedAt === null
        ? {}
        : {
            completedAt: row.completedAt as string,
            result: JSON.parse(row.result as string) as ExecutionConclusion,
          }),
    });
  }
  return executions;
}

function stateFields(run: RunRecord): Omit<RunStateFields, "status"> {
  const { workflow, result } = run;
  const loop = workflow && (activeLoop(workflow) ?? workflow.finishedLoop);
  const resume = resumeReason(run);
  const elapsedMs = Math.max(
    0,
    Date.parse(run.updatedAt) - Date.parse(run.createdAt),
  );
  const { waitingMs, pausedMs } = run.timing ?? { waitingMs: 0, pausedMs: 0 };
  return {
    phase: run.phase,
    ...(resume && { resumeReason: resume }),
    ...(run.resumeAbandonedAt && { resumeAbandonedAt: run.resumeAbandonedAt }),
    ...(run.pause && { pause: run.pause }),
    updatedAt: run.updatedAt,
    ...(result && {
      elapsedMs,
      timing: {
        waitingMs,
        pausedMs,
        executionMs: Math.max(0, elapsedMs - waitingMs - pausedMs),
      },
    }),
    ...(workflow && {
      workflow: {
        ...(loop && { loop }),
        ...(workflow.stepPath && { stepPath: workflow.stepPath }),
        ...(workflow.label && { label: workflow.label }),
        ...(workflow.waitingFor && { waitingFor: workflow.waitingFor }),
        ...(workflow.lastStep && { previous: workflow.lastStep }),
        ...(workflow.current !== undefined && { current: workflow.current }),
        next: workflow.next,
      },
    }),
    questions: run.questions.filter(
      ({ status }) => status === "pending" || status === "deferred",
    ),
    recordedQuestions: run.questions,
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
  executions: readonly ExecutionState[],
): RunState {
  return {
    runId: run.runId,
    entryKind: run.entryKind,
    ...(run.entryId && { entryId: run.entryId }),
    ...(run.entryName && { entryName: run.entryName }),
    loom: run.loom,
    ...(run.displayName !== undefined && { displayName: run.displayName }),
    createdAt: run.createdAt,
    status: runStatus(run.result?.execution.status),
    ...stateFields(run),
    ...summarizeExecutions(executions),
  };
}

// The caller commits this change together with the records it describes.
export function recordStateChange(
  database: DatabaseSync,
  before: RunRecord,
  after: RunRecord,
  historyId: number,
  event: RunFact,
) {
  const set: Partial<RunStateFields> = {};
  const removed: RunStateChange["removed"][number][] = [];
  const question = event.type === "question" ? event.data : undefined;
  // A delivery moves its path to the end. Only an identical last receipt is a no-op.
  const file =
    event.type === "storage" &&
    !isDeepStrictEqual(before.files.at(-1), event.data)
      ? event.data
      : undefined;
  if (before !== after) {
    const previous = stateFields(before);
    const current = stateFields(after);
    for (const [key, value] of Object.entries(current)) {
      if (key === "files" && event.type === "storage") continue;
      if (key === "questions" || key === "recordedQuestions") continue;
      if (!isDeepStrictEqual(previous[key as keyof typeof previous], value))
        Object.assign(set, { [key]: value });
    }
    for (const key of [
      "workflow",
      "elapsedMs",
      "timing",
      "resumeReason",
      "conclusion",
      "outputStatus",
      "interruption",
      "pause",
    ] as const)
      if (key in previous && !(key in current)) removed.push(key);
  }
  const executionId =
    event.type === "execution" ||
    event.type === "agent-receipt" ||
    event.type === "tool-call"
      ? event.data.executionId
      : undefined;
  const execution =
    executionId === undefined
      ? undefined
      : executionStates(database, after.runId, executionId)[0];
  if (
    !question &&
    !file &&
    !execution &&
    !removed.length &&
    !Object.keys(set).length
  )
    return;
  database
    .prepare(`INSERT INTO run_state_updates (run_id, revision, change, history_id)
    SELECT ?, COALESCE(MAX(revision), 0) + 1, ?, ?
    FROM run_state_updates WHERE run_id = ?`)
    .run(
      after.runId,
      JSON.stringify({
        set,
        removed,
        ...(question && { question }),
        ...(file && { file }),
        ...(execution && { execution }),
      } satisfies RunStateChange),
      historyId,
      after.runId,
    );
}
