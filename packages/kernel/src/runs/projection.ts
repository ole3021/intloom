import { formatStepPath } from "@intloom/loom-sdk/framework";
import type {
  ExecutionCompletion,
  ExecutionRecord,
} from "../executions/contracts.ts";
import { withRunFile } from "../protocol/outcome.ts";
import type {
  RunFact,
  RunRecord,
  WorkflowProgress,
  WorkflowCommit,
} from "./contracts.ts";

// Fields not present in the public event, persisted with that fact for recovery.
export interface HistoryMaterial {
  readonly prepared?: Pick<WorkflowProgress, "input" | "next" | "stepPath">;
  readonly commit?: WorkflowCommit;
  readonly label?: string;
  readonly owner?: RunRecord["owner"];
  readonly continuedQuestion?: boolean;
  readonly reasoningEffort?: RunRecord["reasoningEffort"];
  readonly executionSettings?: RunRecord["executionSettings"];
  readonly entryExecutionId?: string;
  readonly entryOutput?: RunRecord["entryOutput"];
  readonly inputResources?: RunRecord["inputResources"];
  readonly cleanupFailures?: RunRecord["cleanupFailures"];
  readonly createdExecution?: ExecutionRecord;
  readonly retainStepInput?: boolean;
  readonly completion?: ExecutionCompletion;
}

export function advanceWorkflow(
  progress: WorkflowProgress,
  commit: WorkflowCommit,
  historyId?: number,
): WorkflowProgress {
  const { stepPath, next } = progress;
  const name = stepPath?.at(-1)?.name;
  if (!stepPath || !name || !next) throw new Error("Missing Workflow position");
  const { nextPath } = commit;
  // A loop head runs both on entry and after each body. In the latter case
  // its old iteration is discarded as part of this same commit.
  const stack = progress.stack.slice(0, stepPath.length - 1);
  const after: WorkflowProgress = {
    input: progress.input,
    ...(progress.preparedRef && { preparedRef: progress.preparedRef }),
    steps: progress.steps,
    ...(progress.refs && { refs: progress.refs }),
    ...(progress.previous && { previous: progress.previous }),
    stack,
    ...(nextPath && { stepPath: nextPath }),
    next: nextPath ? formatStepPath(nextPath) : null,
    ...(progress.finishedLoop && { finishedLoop: progress.finishedLoop }),
    ...(progress.lastStep && { lastStep: progress.lastStep }),
  };
  if (commit.kind === "call") {
    stack.push({
      kind: "workflow",
      input: commit.input,
      steps: {},
      ...(historyId && { inputRef: historyId }),
    });
  } else if (commit.kind === "iterate") {
    stack.push({
      kind: "loop",
      position: commit.position,
      steps: {},
      ...(commit.aggregate !== undefined && {
        aggregate: commit.aggregate,
        ...(historyId && { aggregateRef: historyId }),
      }),
    });
  } else {
    after.lastStep = next;
    if (commit.finished) after.finishedLoop = commit.finished;
    if (commit.control) after.control = commit.control;
    if (commit.exhausted) after.exhausted = true;
    const frame = stack.at(-1);
    const scope = frame ?? after;
    const saved = {
      previous: name,
      steps: { ...scope.steps, [name]: commit.value },
      ...(historyId && { refs: { ...scope.refs, [name]: historyId } }),
    };
    if (frame) stack[stack.length - 1] = { ...frame, ...saved };
    else Object.assign(after, saved);
    // Returning from a child preserves its validated result until the caller
    // commits the output mapping and route. END may leave several loops.
    if (
      !nextPath ||
      (nextPath.length < stepPath.length &&
        nextPath.at(-1)?.kind === "workflow")
    ) {
      stack.length = nextPath ? nextPath.length - 1 : 0;
      if (!commit.exhausted) {
        after.returned = commit.value;
        if (historyId) after.returnedRef = historyId;
      }
    }
  }
  return after;
}

export function projectRun(
  before: RunRecord,
  fact: RunFact,
  at: string,
  material: HistoryMaterial,
  historyId: number,
): RunRecord {
  const { type, data } = fact;
  if (type === "created") return fact.data;
  const prior = before.timing ?? { waitingMs: 0, pausedMs: 0, pending: [] };
  const delta = Math.max(0, Date.parse(at) - Date.parse(before.updatedAt));
  const suspended =
    before.phase === "paused" ||
    before.phase === "finished" ||
    !!before.interruption;
  const timing = {
    pausedMs: prior.pausedMs + (suspended ? delta : 0),
    waitingMs:
      prior.waitingMs + (!suspended && prior.pending.length ? delta : 0),
    pending: prior.pending,
  };
  if (type === "question") {
    const pending = prior.pending.filter((id) => id !== data.questionId);
    if (data.status === "pending" || data.status === "deferred")
      pending.push(data.questionId);
    timing.pending = pending;
  }
  const record = { ...before, updatedAt: at, timing };
  switch (type) {
    case "resume-abandoned":
      // The decision is later than the result. Preserve the Run's elapsed time.
      return { ...before, resumeAbandonedAt: at };
    case "phase": {
      if (material.owner) {
        delete record.reasoningEffort;
        delete record.result;
        delete record.resultRef;
        delete record.interruption;
        delete record.pause;
        if (record.workflow) {
          record.workflow = { ...record.workflow };
          if (!record.workflow.waitingFor) delete record.workflow.current;
          if (material.continuedQuestion) delete record.workflow.waitingFor;
        }
        return {
          ...record,
          owner: material.owner,
          ...(material.executionSettings && {
            executionSettings: material.executionSettings,
          }),
          ...(material.reasoningEffort && {
            reasoningEffort: material.reasoningEffort,
          }),
          phase: data.phase,
        };
      }
      if (data.phase === "paused") {
        record.processes = [];
        if (material.cleanupFailures)
          record.cleanupFailures = material.cleanupFailures;
        if (record.workflow && !record.workflow.waitingFor) {
          record.workflow = { ...record.workflow };
          delete record.workflow.current;
        }
      }
      if (data.phase === "cancelling") {
        delete record.pause;
        if (record.workflow?.waitingFor) {
          record.workflow = { ...record.workflow };
          delete record.workflow.waitingFor;
        }
      }
      return {
        ...record,
        phase: data.phase,
        ...(data.pause && { pause: data.pause }),
        ...(material.entryOutput && { entryOutput: material.entryOutput }),
        ...(material.prepared && {
          workflow: {
            ...material.prepared,
            preparedRef: historyId,
            steps: {},
            stack: [],
          },
        }),
        ...(material.inputResources && {
          inputResources: material.inputResources,
        }),
      };
    }
    case "step": {
      const progress = before.workflow;
      if (!progress) throw new Error("Workflow progress missing at Step fact");
      if (data.action === "started")
        return {
          ...record,
          phase: "running",
          workflow: {
            ...progress,
            current: data.name,
            ...(material.label && { label: material.label }),
          },
        };
      if (data.action === "stopped") return record;
      if (!material.commit) throw new Error("Missing Workflow commit");
      return {
        ...record,
        workflow: advanceWorkflow(progress, material.commit, historyId),
      };
    }
    case "question":
      return {
        ...record,
        ...(data.origin === "workflow" &&
          data.status === "pending" &&
          before.workflow && {
            workflow: { ...before.workflow, waitingFor: data.questionId },
          }),
        questions: [
          ...before.questions.filter(
            (item) => item.questionId !== data.questionId,
          ),
          data,
        ],
      };
    case "storage":
      return {
        ...record,
        files: withRunFile(before.files, data),
      };
    case "process": {
      const others = before.processes.filter(
        (item) => item.pid !== data.process.pid,
      );
      return {
        ...record,
        processes: data.active ? [...others, data.process] : others,
      };
    }
    case "execution":
      return {
        ...record,
        ...(material.completion?.result.status === "succeeded" &&
          before.workflow?.current && {
            workflow: {
              ...before.workflow,
              completedExecution: data.executionId,
            },
          }),
        ...(material.retainStepInput &&
          before.workflow &&
          material.createdExecution?.input !== undefined && {
            workflow: {
              ...before.workflow,
              stepInput: material.createdExecution.input,
              stepInputRef: historyId,
            },
          }),
        ...(material.entryExecutionId && {
          entryExecutionId: material.entryExecutionId,
        }),
        ...(material.inputResources && {
          inputResources: material.inputResources,
        }),
      };
    case "interrupted":
      return { ...record, interruption: data };
    case "finished":
      return {
        ...record,
        result: data,
        ...(data.value !== undefined && { resultRef: historyId }),
        phase: "finished",
        processes: [],
        cleanupFailures: material.cleanupFailures ?? [],
      };
    case "shared-work-dir":
      return record;
    case "tool-call":
    case "answer":
    case "model-warning":
    case "boundary":
    case "agent-receipt":
      return before;
  }
}
