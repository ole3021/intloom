import type { PageOptions } from "../../persistence/pagination.ts";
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
  HistoricalAuthorization,
  AuthorizationRequest,
} from "../contracts.ts";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import { history } from "../../protocol/history.ts";

export interface HistoryPageOptions extends PageOptions {
  /** Limit the first page to facts included in this Run state snapshot. */
  readonly through?: string;
}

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
type PublicAuthorization = Pick<
  HistoricalAuthorization,
  "id" | "exeId" | "status" | "createdAt" | "updatedAt" | "kind"
> & {
  readonly request:
    | { readonly kind: "command" }
    | Pick<
        Extract<AuthorizationRequest, { kind: "path" }>,
        "kind" | "operation"
      >;
};
export type RunHistoryEntry =
  | Exclude<HistoryEntry, { type: "created" | "authorization" }>
  | (HistoryIdentity & { readonly cancellationReason?: string } & (
        | { readonly type: "created"; readonly data: PublicCreation }
        | { readonly type: "authorization"; readonly data: PublicAuthorization }
      ));

/** The local service exposes recorded business data without the host's launch or authorization material. */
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
    case "authorization": {
      const { id, exeId, status, createdAt, updatedAt, kind, request } =
        entry.data;
      return {
        ...entry,
        data: {
          id,
          exeId,
          status,
          createdAt,
          updatedAt,
          kind,
          request:
            request.kind === "path"
              ? { kind: request.kind, operation: request.operation }
              : { kind: request.kind },
        },
      };
    }
    case "resume-abandoned":
    case "phase":
    case "exe":
    case "question":
    case "authorization-answer":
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
      exeId: string;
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
  | { type: "exe"; exeId: string; action: "created" | "completed" }
  | {
      type: "question";
      questionId: string;
      exeId?: string;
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
      effort?: AgentFacts["effort"];
      modelRef?: AgentFacts["modelRef"];
      modelPurpose?: AgentFacts["modelPurpose"];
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
    case "resume-abandoned":
      return { type, step: data.step };
    case "tool-call":
      return {
        type,
        exeId: data.exeId,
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
        ...(data.exeId && { exeId: data.exeId }),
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
        ...data.facts,
      } as const;
  }
}

export function historySummary(detail: HistoryEntry): HistorySummary {
  const { historyId, runId, at, attempt, continuation, exeId } = detail;
  try {
    const entry = {
      historyId,
      ...(exeId && { exeId }),
      runId,
      at,
      ...(attempt !== undefined && { attempt }),
      ...(continuation && { continuation }),
      ...fact(detail),
    };
    if (history.safeParse(entry).success) return entry;
  } catch {
    // A legacy fact may be missing a field used by the current projection.
  }
  return { historyId, runId, at, type: "unavailable" };
}
