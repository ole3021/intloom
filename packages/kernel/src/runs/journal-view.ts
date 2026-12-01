import type { AgentFacts, ExecutionResult } from "../executions/contracts.ts";
import type { LoomErrorType } from "../errors.ts";
import type { PageOptions } from "../persistence/pagination.ts";
import type {
  AgentReceiptEntry,
  BoundaryEntry,
  BoundaryFact,
  JournalDetail,
  RunEventInput,
  ToolCallEntry,
  RunRecord,
  RunInteraction,
  AuthorizationAnswer,
} from "./contracts.ts";
import type { AskSubmission } from "@intloom/loom-sdk";

export interface RunJournalQuery extends PageOptions {
  readonly attempt?: number;
  readonly executionId?: string;
}

interface JournalIdentity {
  readonly executionId?: string;
  readonly journalId: number;
  readonly runId: string;
  readonly at: string;
  readonly attempt?: number;
  readonly continuation?: JournalDetail["continuation"];
}

export type RunJournalDetail = JournalIdentity &
  (RunEventInput | BoundaryEntry | AgentReceiptEntry | ToolCallEntry) & {
    readonly cancellationReason?: string;
  };

type JournalFact =
  | {
      type: "tool-call";
      executionId: string;
      callId: string;
      name: string;
      status: ToolCallEntry["data"]["call"]["status"];
    }
  | { type: "created"; entryKind: RunRecord["entryKind"] }
  | { type: "phase" | "interrupted"; phase: RunRecord["phase"] }
  | { type: "execution"; executionId: string; action: "created" | "completed" }
  | {
      type: "interaction";
      interactionId: string;
      executionId: string;
      kind: RunInteraction["kind"];
      status: RunInteraction["status"];
    }
  | { type: "storage"; change: "created"; path: string }
  | { type: "step"; name: string; action: "started" }
  | { type: "step"; name: string; action: "committed"; next: string | null }
  | {
      type: "step";
      name: string;
      action: "stopped";
      status: ExecutionResult["status"];
      errorType?: LoomErrorType;
    }
  | { type: "shared-work-dir"; path: string }
  | {
      type: "answer";
      interactionId: string;
      submission: AskSubmission["status"] | AuthorizationAnswer;
      status: "pending" | "accepted";
    }
  | {
      type: "process";
      process: RunRecord["processes"][number];
      active: boolean;
    }
  | {
      type: "finished";
      status: ExecutionResult["status"];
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
      usage?: AgentFacts["usage"];
    };

export type RunJournalSummary = JournalIdentity & Readonly<JournalFact>;

function outcome<T extends ExecutionResult | BoundaryFact["outcome"]>(
  result: T,
): { status: T["status"]; errorType?: LoomErrorType } {
  return "error" in result
    ? { status: result.status, errorType: result.error.type }
    : { status: result.status };
}

function fact(detail: RunJournalDetail): JournalFact {
  const { type, data } = detail;
  switch (type) {
    case "tool-call":
      return {
        type,
        executionId: data.executionId,
        callId: data.call.callId,
        name: data.call.name,
        status: data.call.status,
      };
    case "created":
      return { type, entryKind: data.entryKind } as const;
    case "phase":
      return { type, phase: data.phase } as const;
    case "execution":
      return {
        type,
        executionId: data.executionId,
        action: data.action,
      } as const;
    case "interaction":
      return {
        type,
        interactionId: data.id,
        executionId: data.executionId,
        kind: data.kind,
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
        interactionId: data.id,
        status: data.result.status,
        submission:
          typeof data.answer === "string" ? data.answer : data.answer.status,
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
        model: data.facts.model,
        ...(data.facts.usage && { usage: data.facts.usage }),
      } as const;
  }
}

export function journalSummary(detail: RunJournalDetail): RunJournalSummary {
  const { journalId, runId, at, attempt, continuation, executionId } = detail;
  return {
    journalId,
    ...(executionId && { executionId }),
    runId,
    at,
    ...(attempt !== undefined && { attempt }),
    ...(continuation && { continuation }),
    ...fact(detail),
  };
}
