import type { ExeCompletion, ExeRecord } from "../executions/contracts.ts";
import { withRunFile } from "../protocol/outcome.ts";
import type {
  RunFact,
  RunRecord,
  WorkflowProgress,
  LoopCommit,
} from "./contracts.ts";
import { loopPosition } from "./contracts.ts";

// Fields not present in the public event, persisted with that fact for recovery.
export interface HistoryMaterial {
  readonly prepared?: Pick<WorkflowProgress, "input" | "next" | "firstInput">;
  readonly stepValue?: WorkflowProgress["steps"][string];
  readonly loop?: LoopCommit;
  readonly label?: string;
  readonly owner?: RunRecord["owner"];
  readonly continuedQuestion?: boolean;
  readonly reasoningEffort?: RunRecord["reasoningEffort"];
  readonly executionSettings?: RunRecord["executionSettings"];
  readonly entryExeId?: string;
  readonly entryOutput?: RunRecord["entryOutput"];
  readonly inputResources?: RunRecord["inputResources"];
  readonly boundInput?: RunRecord["boundInput"];
  readonly cleanupFailures?: RunRecord["cleanupFailures"];
  readonly createdExe?: ExeRecord;
  readonly retainStepInput?: boolean;
  readonly completion?: ExeCompletion;
}

export function advanceWorkflow(
  progress: WorkflowProgress,
  name: string,
  next: string | null,
  { stepValue, loop }: HistoryMaterial,
  historyId?: number,
): WorkflowProgress {
  const refs = { ...progress.refs };
  const steps = { ...progress.steps };
  if (loop && progress.loop) {
    for (const member of progress.loop.members) {
      delete steps[member];
      delete refs[member];
    }
  }
  if (stepValue) {
    steps[name] = stepValue;
    if (historyId) refs[name] = historyId;
  } else if (!loop?.position)
    throw new Error("Step commit is missing its value");
  const position = loop ? loop.position : progress.loop;
  const finishedLoop =
    loop?.finished ??
    progress.finishedLoop ??
    (progress.loop && next === null
      ? { ...loopPosition(progress.loop), finished: true as const }
      : undefined);
  const aggregateRef = loop
    ? loop.position?.aggregate !== undefined && historyId
    : progress.aggregateRef;
  return {
    input: progress.input,
    ...(progress.preparedRef && { preparedRef: progress.preparedRef }),
    ...(aggregateRef && { aggregateRef }),
    next,
    steps,
    ...(position && !finishedLoop && { loop: position }),
    ...(finishedLoop && { finishedLoop }),
    ...(position &&
      !finishedLoop &&
      progress.firstInput !== undefined && { firstInput: progress.firstInput }),
    ...(historyId && { refs }),
    ...(stepValue && { previous: name }),
    ...(loop?.exhausted && { exhausted: true }),
  };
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
      if (material.prepared) delete record.boundInput;
      return {
        ...record,
        phase: data.phase,
        ...(data.pause && { pause: data.pause }),
        ...(material.boundInput !== undefined && {
          boundInput: material.boundInput,
        }),
        ...(material.entryOutput && { entryOutput: material.entryOutput }),
        ...(material.prepared && {
          workflow: { ...material.prepared, preparedRef: historyId, steps: {} },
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
      return {
        ...record,
        workflow: advanceWorkflow(
          progress,
          data.name,
          data.next,
          material,
          historyId,
        ),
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
    case "exe":
      return {
        ...record,
        ...(material.completion?.result.status === "succeeded" &&
          before.workflow?.current && {
            workflow: { ...before.workflow, completedExe: data.exeId },
          }),
        ...(material.retainStepInput &&
          before.workflow &&
          material.createdExe?.input !== undefined && {
            workflow: {
              ...before.workflow,
              stepInput: material.createdExe.input,
              stepInputRef: historyId,
            },
          }),
        ...(material.entryExeId && {
          entryExeId: material.entryExeId,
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
