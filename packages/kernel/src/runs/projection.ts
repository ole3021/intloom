import type {
  ExecutionCompletion,
  ExecutionRecord,
} from "../executions/contracts.ts";
import type { RunFact, RunRecord, WorkflowProgress } from "./contracts.ts";

// Fields not present in the public event, persisted with that fact for recovery.
export interface JournalMaterial {
  readonly prepared?: Pick<WorkflowProgress, "input" | "next">;
  readonly stepValue?: WorkflowProgress["steps"][string];
  readonly owner?: RunRecord["owner"];
  readonly entryExecutionId?: string;
  readonly inputResources?: RunRecord["inputResources"];
  readonly cleanupFailures?: RunRecord["cleanupFailures"];
  readonly createdExecution?: ExecutionRecord;
  readonly completion?: ExecutionCompletion;
}

export function projectRun(
  before: RunRecord,
  fact: RunFact,
  at: string,
  material: JournalMaterial,
): RunRecord {
  const { type, data } = fact;
  const record = { ...before, updatedAt: at };
  switch (type) {
    case "created":
      return data;
    case "phase": {
      if (material.owner && before.workflow) {
        const { current: _current, ...workflow } = before.workflow;
        delete record.result;
        delete record.interruption;
        return {
          ...record,
          owner: material.owner,
          phase: data.phase,
          workflow,
        };
      }
      return {
        ...record,
        phase: data.phase,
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
    case "interaction":
      return {
        ...record,
        interactions: [
          ...before.interactions.filter((item) => item.id !== data.id),
          data,
        ],
      };
    case "storage":
      return {
        ...record,
        files: [
          ...before.files.filter((item) => item.path !== data.path),
          data,
        ],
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
        phase: "finished",
        processes: [],
        cleanupFailures: material.cleanupFailures ?? [],
      };
    case "shared-work-dir":
      return record;
    case "tool-call":
    case "answer":
    case "boundary":
    case "agent-receipt":
      return before;
  }
}
