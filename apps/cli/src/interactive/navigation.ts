import { isDeepStrictEqual } from "node:util";
import type {
  RunEffort,
  RunHit,
  RunHistoryEntry,
} from "@intloom/kernel/protocol";
import type { Loaded, Row, WorkspaceApi } from "../operations/workspace.ts";
import type { QuestionDraft } from "./detail/question.tsx";
import type { Draft } from "./setup/inputs.ts";
import { t } from "./ui/messages.ts";

export type Creation = Extract<RunHistoryEntry, { type: "created" }>["data"];
export type Page =
  | "runs"
  | "looms"
  | "versions"
  | "service"
  | "inbox"
  | "settings";
export type ModelTarget =
  | {
      loom: Row["loom"];
      entryId?: string | undefined;
      reasoningEffort?: RunEffort | undefined;
      guide?: boolean;
    }
  | { name: string; projectDir?: string };

export async function loadTarget(api: WorkspaceApi, target: ModelTarget) {
  if (!("loom" in target)) return api.resolveLoom(target);
  const { loom, entryId, reasoningEffort } = target;
  if (loom.source === "installed") throw new Error(t.bindingChanged);
  const loaded = await api.resolveLoom({
    ...(loom.source === "local-build"
      ? { directory: loom.directory }
      : {
          name: loom.name,
          ...(loom.source === "managed" && { version: loom.version }),
          ...("projectDir" in loom &&
            loom.projectDir && { projectDir: loom.projectDir }),
        }),
    ...(entryId && { entryId }),
    ...(reasoningEffort && { reasoningEffort }),
  });
  if (!isDeepStrictEqual(loaded.loom, loom)) throw new Error(t.bindingChanged);
  return loaded;
}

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
