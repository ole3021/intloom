import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { AgentFacts, ExeResult } from "../../executions/contracts.ts";
import type { RunFact, RunRecord } from "../contracts.ts";
import { runStatus } from "../outcome.ts";
import type {
  ExeState,
  RunState,
  RunStateChange,
  RunStateFields,
} from "../../protocol/event.ts";

function exeStates(database: DatabaseSync, runId: string) {
  const receipts = new Map<string, AgentFacts>();
  for (const row of database
    .prepare(
      `SELECT json_extract(record, '$.data') AS receipt FROM run_events
     WHERE run_id = ? AND json_extract(record, '$.type') = 'agent-receipt'
     ORDER BY sequence`,
    )
    .iterate(runId)) {
    const receipt = JSON.parse(row.receipt as string) as {
      exeId: string;
      facts: AgentFacts;
    };
    receipts.set(receipt.exeId, receipt.facts);
  }
  const executions: ExeState[] = [];
  for (const row of database
    .prepare(
      `SELECT execution_id, json_extract(record, '$.kind') AS kind,
      json_extract(record, '$.createdAt') AS createdAt,
      json_extract(record, '$.completion.completedAt') AS completedAt,
      json_extract(record, '$.completion.result') AS result,
      json_extract(record, '$.completion.agent') AS agent
     FROM executions WHERE run_id = ? AND mode = 'run' ORDER BY position`,
    )
    .iterate(runId)) {
    const exeId = row.execution_id as string;
    const kind = row.kind as ExeState["kind"];
    const facts =
      receipts.get(exeId) ??
      (row.agent === null
        ? undefined
        : (JSON.parse(row.agent as string) as AgentFacts));
    executions.push({
      exeId,
      kind,
      ...(facts?.usage && { usage: facts.usage }),
      createdAt: row.createdAt as string,
      ...(row.completedAt === null
        ? {}
        : {
            completedAt: row.completedAt as string,
            result: JSON.parse(row.result as string) as ExeResult,
          }),
    });
  }
  return executions;
}

function summarizeExes(exes: readonly ExeState[]) {
  const usage: RunState["usage"] = {};
  let agentExes = 0;
  for (const exe of exes) {
    if (exe.kind !== "agent") continue;
    agentExes++;
    for (const field of [
      "inputTokens",
      "outputTokens",
      "totalTokens",
    ] as const) {
      const count = exe.usage?.[field];
      if (count === undefined) continue;
      const previous = usage[field];
      usage[field] = {
        known: (previous?.known ?? 0) + count,
        reportedBy: (previous?.reportedBy ?? 0) + 1,
      };
    }
  }
  return { exes, agentExes, usage };
}

function stateFields(run: RunRecord): Omit<RunStateFields, "status"> {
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
  return projectRunState(run, exeStates(database, run.runId));
}

export function projectRunState(
  run: RunRecord,
  executions: readonly ExeState[],
): RunState {
  return {
    runId: run.runId,
    entryKind: run.entryKind,
    loom: run.loom,
    createdAt: run.createdAt,
    status: runStatus(run.result?.execution.status),
    ...stateFields(run),
    ...summarizeExes(executions),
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
      if (!isDeepStrictEqual(previous[key as keyof typeof previous], value))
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
  const exeId =
    event.type === "exe" || event.type === "agent-receipt"
      ? event.data.exeId
      : undefined;
  const executions =
    exeId === undefined ? [] : exeStates(database, after.runId);
  const exe = executions.find((item) => item.exeId === exeId);
  if (exe?.kind === "agent") {
    const { agentExes, usage } = summarizeExes(executions);
    Object.assign(set, { agentExes, usage });
  }
  if (!file && !exe && !removed.length && !Object.keys(set).length) return;
  database
    .prepare(`INSERT INTO run_state_updates (run_id, revision, change, history_id)
    SELECT ?, COALESCE(MAX(revision), 0) + 1, ?, ?
    FROM run_state_updates WHERE run_id = ?`)
    .run(
      after.runId,
      JSON.stringify({
        set,
        removed,
        ...(file && { file }),
        ...(exe && { exe }),
      } satisfies RunStateChange),
      historyId,
      after.runId,
    );
}
