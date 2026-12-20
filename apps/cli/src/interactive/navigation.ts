import type {
  RunEffort,
  RunHit,
  RunHistoryEntry,
} from "@intloom/kernel/protocol";
import type { Loaded, Row, WorkspaceApi } from "../operations/workspace.ts";
import type { QuestionDraft } from "./detail/question.tsx";
import type { Draft } from "./setup/inputs.ts";

export type Creation = Extract<RunHistoryEntry, { type: "created" }>["data"];
export type Page = "runs" | "looms" | "service" | "inbox" | "settings";
export type ModelTarget =
  | {
      loom: Row["loom"];
      reasoningEffort?: RunEffort | undefined;
      guide?: boolean;
    }
  | { name: string; projectDir?: string };
export interface Navigation {
  api: WorkspaceApi;
  stopped: boolean;
  projectDir: string | undefined;
  models: (target: ModelTarget) => void;
  drafts: Map<string, Draft>;
  answers: Map<string, QuestionDraft>;
  resumeDraft: (draft: Draft) => void;
  go: (page: Page) => void;
  back: (notice?: string) => void;
  detail: (runId: string, hit?: RunHit) => void;
  setup: (
    loaded: Loaded,
    previous?: Creation,
    error?: { message: string; unknown: boolean },
  ) => void;
  started: (runId: string) => void;
}
