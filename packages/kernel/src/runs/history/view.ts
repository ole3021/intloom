import type { AgentFacts, ExeResult } from "../../executions/contracts.ts";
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
  AuthorizationAnswer,
} from "../contracts.ts";
import type { AskSubmission } from "@intloom/loom-sdk/framework";

interface HistoryIdentity {
  readonly exeId?: string;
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

type HistoryFact =
  | {
      type: "tool-call";
      exeId: string;
      callId: string;
      name: string;
      status: ToolCallEntry["data"]["call"]["status"];
    }
  | { type: "created"; entryKind: RunRecord["entryKind"] }
  | { type: "phase" | "interrupted"; phase: RunRecord["phase"] }
  | { type: "exe"; exeId: string; action: "created" | "completed" }
  | {
      type: "question";
      questionId: string;
      exeId: string;
      status: Question["status"];
    }
  | {
      type: "storage";
      change: RunRecord["files"][number]["change"];
      path: string;
    }
  | {
      type: "authorization";
      id: string;
      exeId: string;
      status: Question["status"];
    }
  | {
      type: "authorization-answer";
      id: string;
      submission: AuthorizationAnswer;
      status: "accepted";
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
      status: ExeResult["status"];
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
      status: ExeResult["status"];
      errorType?: LoomErrorType;
    }
  | {
      type: "boundary";
      boundary: BoundaryFact["boundary"];
      exeId?: string;
      status: BoundaryFact["outcome"]["status"];
      errorType?: LoomErrorType;
    }
  | {
      type: "agent-receipt";
      exeId: string;
      model: string;
      usage?: AgentFacts["usage"];
    };

export type HistorySummary = HistoryIdentity & Readonly<HistoryFact>;

function outcome<T extends ExeResult | BoundaryFact["outcome"]>(
  result: T,
): { status: T["status"]; errorType?: LoomErrorType } {
  return "error" in result
    ? { status: result.status, errorType: result.error.type }
    : { status: result.status };
}

function fact(detail: HistoryEntry): HistoryFact {
  const { type, data } = detail;
  switch (type) {
    case "tool-call":
      return {
        type,
        exeId: data.exeId,
        callId: data.call.callId,
        name: data.call.name,
        status: data.call.status,
      };
    case "created":
      return { type, entryKind: data.entryKind } as const;
    case "phase":
      return { type, phase: data.phase } as const;
    case "exe":
      return {
        type,
        exeId: data.exeId,
        action: data.action,
      } as const;
    case "authorization":
      return { type, id: data.id, exeId: data.exeId, status: data.status };
    case "authorization-answer":
      return {
        type,
        id: data.id,
        submission: data.answer,
        status: data.result.status,
      };
    case "model-warning":
      return { type, ...data };
    case "question":
      return {
        type,
        questionId: data.questionId,
        exeId: data.exeId,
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
        ...(data.exeId && { exeId: data.exeId }),
        ...outcome(data.outcome),
      } as const;
    case "agent-receipt":
      return {
        type,
        exeId: data.exeId,
        model: data.facts.model,
        ...(data.facts.usage && { usage: data.facts.usage }),
      } as const;
  }
}

export function historySummary(detail: HistoryEntry): HistorySummary {
  const { historyId, runId, at, attempt, continuation, exeId } = detail;
  return {
    historyId,
    ...(exeId && { exeId }),
    runId,
    at,
    ...(attempt !== undefined && { attempt }),
    ...(continuation && { continuation }),
    ...fact(detail),
  };
}
