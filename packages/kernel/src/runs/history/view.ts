import type { PageOptions } from "../../persistence/pagination.ts";
import type {
  AgentFacts,
  ExecutionConclusion,
} from "../../executions/contracts.ts";
import type { LoomErrorType } from "../../errors.ts";
import type {
  AgentReceiptEntry,
  BoundaryEntry,
  BoundaryFact,
  HistoryLinks,
  RunEventInput,
  ToolCallEntry,
  RunRecord,
  Question,
} from "../contracts.ts";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import { history } from "../../protocol/history.ts";

export interface HistoryPageOptions extends PageOptions {
  /** Limit the first page to facts included in this Run state snapshot. */
  readonly through?: string;
}

interface HistoryIdentity {
  readonly stepPath?: import("@intloom/loom-sdk/framework").StepPath;
  readonly loop?: import("../contracts.ts").LoopPosition;
  readonly executionId?: string;
  readonly historyId: number;
  readonly runId: string;
  readonly at: string;
  readonly attempt?: number;
  readonly continuation?: HistoryLinks["continuation"];
}

export type HistoryEntry = HistoryIdentity &
  (RunEventInput | BoundaryEntry | AgentReceiptEntry | ToolCallEntry) & {
    readonly cancellationReason?: string;
  };

type PublicCreation = Pick<
  RunRecord,
  | "runId"
  | "loom"
  | "entryKind"
  | "entryId"
  | "entryName"
  | "createdAt"
  | "input"
  | "inputResources"
  | "workDir"
  | "declaredOutputs"
  | "displayName"
  | "workDirSource"
>;
export type RunHistoryEntry =
  | Exclude<HistoryEntry, { type: "created" }>
  | (HistoryIdentity & {
      readonly type: "created";
      readonly data: PublicCreation;
    });

/** The local service exposes business data without the host's launch material. */
export function runHistoryEntry(entry: HistoryEntry): RunHistoryEntry {
  switch (entry.type) {
    case "created": {
      const {
        runId,
        loom,
        entryKind,
        entryId,
        entryName,
        createdAt,
        input,
        inputResources,
        workDir,
        declaredOutputs,
        displayName,
        workDirSource,
      } = entry.data;
      return {
        ...entry,
        data: {
          runId,
          loom,
          entryKind,
          ...(entryId && { entryId }),
          ...(entryName && { entryName }),
          createdAt,
          input,
          workDir,
          ...(inputResources !== undefined && { inputResources }),
          ...(declaredOutputs !== undefined && { declaredOutputs }),
          ...(displayName !== undefined && { displayName }),
          ...(workDirSource !== undefined && { workDirSource }),
        },
      };
    }
    case "resume-abandoned":
    case "phase":
    case "execution":
    case "question":
    case "model-warning":
    case "storage":
    case "step":
    case "shared-work-dir":
    case "answer":
    case "process":
    case "interrupted":
    case "finished":
    case "boundary":
    case "agent-receipt":
    case "tool-call":
      return entry;
  }
}

type HistoryFact =
  | { type: "unavailable" }
  | { type: "resume-abandoned"; step: string }
  | {
      type: "tool-call";
      executionId: string;
      callId: string;
      name: string;
      status: ToolCallEntry["data"]["call"]["status"];
    }
  | ({ type: "created" } & Pick<
      RunRecord,
      "entryKind" | "entryId" | "entryName"
    >)
  | {
      type: "phase" | "interrupted";
      phase: RunRecord["phase"];
      pause?: RunRecord["pause"];
    }
  | { type: "execution"; executionId: string; action: "created" | "completed" }
  | {
      type: "question";
      questionId: string;
      executionId?: string;
      status: Question["status"];
    }
  | {
      type: "storage";
      change: RunRecord["files"][number]["change"];
      path: string;
    }
  | ({ type: "model-warning" } & Extract<
      RunEventInput,
      { type: "model-warning" }
    >["data"])
  | { type: "step"; name: string; action: "started" }
  | { type: "step"; name: string; action: "committed"; next: string | null }
  | {
      type: "step";
      name: string;
      action: "stopped";
      status: ExecutionConclusion["status"];
      errorType?: LoomErrorType;
    }
  | { type: "shared-work-dir"; path: string }
  | {
      type: "answer";
      questionId: string;
      submission: AskSubmission["status"];
      status: "pending" | "accepted";
    }
  | {
      type: "process";
      process: RunRecord["processes"][number];
      active: boolean;
    }
  | {
      type: "finished";
      status: ExecutionConclusion["status"];
      errorType?: LoomErrorType;
    }
  | {
      type: "boundary";
      boundary: BoundaryFact["boundary"];
      executionId?: string;
      status: BoundaryFact["outcome"]["status"];
      errorType?: LoomErrorType;
    }
  | {
      type: "agent-receipt";
      executionId: string;
      model: string;
      metrics?: AgentFacts["metrics"];
      usage?: AgentFacts["usage"];
      effort?: AgentFacts["effort"];
      modelRef?: AgentFacts["modelRef"];
      modelPurpose?: AgentFacts["modelPurpose"];
    };

export type HistorySummary = HistoryIdentity & Readonly<HistoryFact>;

function outcome<T extends ExecutionConclusion | BoundaryFact["outcome"]>(
  result: T,
): { status: T["status"]; errorType?: LoomErrorType } {
  return "error" in result
    ? { status: result.status, errorType: result.error.type }
    : { status: result.status };
}

function fact(detail: HistoryEntry): HistoryFact {
  const { type, data } = detail;
  switch (type) {
    case "resume-abandoned":
      return { type, step: data.step };
    case "tool-call":
      return {
        type,
        executionId: data.executionId,
        callId: data.call.callId,
        name: data.call.name,
        status: data.call.status,
      };
    case "created":
      return {
        type,
        entryKind: data.entryKind,
        ...(data.entryId && { entryId: data.entryId }),
        ...(data.entryName && { entryName: data.entryName }),
      };
    case "phase":
      return { type, ...data } as const;
    case "execution":
      return {
        type,
        executionId: data.executionId,
        action: data.action,
      } as const;
    case "model-warning":
      return { type, ...data };
    case "question":
      return {
        type,
        questionId: data.questionId,
        ...(data.executionId && { executionId: data.executionId }),
        status: data.status,
      } as const;
    case "storage":
      return { type, change: data.change, path: data.path } as const;
    case "step":
      if (data.action === "stopped")
        return {
          type,
          name: data.name,
          action: data.action,
          ...outcome(data.result),
        };
      if (data.action === "committed")
        return { type, name: data.name, action: data.action, next: data.next };
      return { type, name: data.name, action: data.action };
    case "shared-work-dir":
      return { type, path: data.path } as const;
    case "answer":
      return {
        type,
        questionId: data.questionId,
        status: data.result.status,
        submission: data.answer.status,
      } as const;
    case "process":
      return { type, process: data.process, active: data.active } as const;
    case "interrupted":
      return { type, phase: data.phase } as const;
    case "finished":
      return { type, ...outcome(data.execution) } as const;
    case "boundary":
      return {
        type,
        boundary: data.boundary,
        ...(data.executionId && { executionId: data.executionId }),
        ...outcome(data.outcome),
      } as const;
    case "agent-receipt":
      return {
        type,
        executionId: data.executionId,
        ...data.facts,
      } as const;
  }
}

export function historySummary(detail: HistoryEntry): HistorySummary {
  const { historyId, runId, at, attempt, continuation, executionId } = detail;
  try {
    const entry = {
      historyId,
      ...(detail.loop && { loop: detail.loop }),
      ...(detail.stepPath && { stepPath: detail.stepPath }),
      ...(executionId && { executionId }),
      runId,
      at,
      ...(attempt !== undefined && { attempt }),
      ...(continuation && { continuation }),
      ...fact(detail),
    };
    if (history.safeParse(entry).success) return entry;
  } catch {
    // An unreadable fact must not hide the rest of the page.
  }
  return { historyId, runId, at, type: "unavailable" };
}
