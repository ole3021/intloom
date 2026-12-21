import type { ExeCompletion, ExeRecord } from "../executions/contracts.ts";
import { withRunFile } from "../protocol/outcome.ts";
import type {
  Question,
  RunFact,
  RunRecord,
  WorkflowProgress,
} from "./contracts.ts";

// Fields not present in the public event, persisted with that fact for recovery.
export interface HistoryMaterial {
  readonly prepared?: Pick<WorkflowProgress, "input" | "next" | "firstInput">;
  readonly stepValue?: WorkflowProgress["steps"][string];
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

/** Historical acceptances can still contain the preceding invalid attempt. */
export function projectQuestion(question: Question): Question {
  if (
    (question.status !== "answered" && question.status !== "skipped") ||
    (question.draft === undefined && !question.issues.length)
  )
    return question;
  const { draft: _draft, ...accepted } = question;
  return { ...accepted, issues: [] };
}

export function projectRunQuestions(run: RunRecord): RunRecord {
  return { ...run, questions: run.questions.map(projectQuestion) };
}

export function projectRun(
  before: RunRecord,
  fact: RunFact,
  at: string,
  material: HistoryMaterial,
): RunRecord {
  const { type, data } = fact;
  const record = { ...before, updatedAt: at };
  switch (type) {
    case "created":
      return data;
    case "resume-abandoned":
      // The decision is later than the result. Preserve the Run's elapsed time.
      return { ...before, resumeAbandonedAt: at };
    case "phase": {
      if (material.owner) {
        delete record.reasoningEffort;
        delete record.result;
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
          workflow: { ...material.prepared, steps: {} },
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
          workflow: { ...progress, current: data.name },
        };
      if (data.action === "stopped") return record;
      if (!material.stepValue)
        throw new Error("Step commit is missing its value");
      return {
        ...record,
        workflow: {
          input: progress.input,
          next: data.next,
          previous: data.name,
          steps: { ...progress.steps, [data.name]: material.stepValue },
        },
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
    case "authorization":
      return {
        ...record,
        authorizations: [
          ...(before.authorizations ?? []).filter(
            (item) => item.id !== data.id,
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
        ...(material.retainStepInput &&
          before.workflow &&
          material.createdExe?.input !== undefined && {
            workflow: {
              ...before.workflow,
              stepInput: material.createdExe.input,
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
        phase: "finished",
        processes: [],
        cleanupFailures: material.cleanupFailures ?? [],
      };
    case "shared-work-dir":
      return record;
    case "tool-call":
    case "answer":
    case "authorization-answer":
    case "model-warning":
    case "boundary":
    case "agent-receipt":
      return before;
  }
}
