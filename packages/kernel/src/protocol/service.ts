import { z } from "zod";
import { LoomError } from "../errors.ts";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import type {
  LoadedLocalLoom,
  LoadedLoom,
  LoadLoomInput,
  ListLoomsOptions,
  LoomListEntry,
  AcquireLoomInput,
  LocalLoomSelection,
} from "../installations/contracts.ts";
import type { Page } from "../persistence/pagination.ts";
import type {
  Question,
  RunQuery,
  RunSummary,
  StartRunInput,
} from "../runs/contracts.ts";
import type { HistorySummary } from "../runs/history/view.ts";
import type {
  LoomSettings,
  EffectiveModels,
  SettingsScope,
} from "../settings.ts";
import type { SubmissionResult } from "../tools/interactions.ts";
import type { RunStateSnapshot } from "./event.ts";
import type { RunFileLocation, RunOutcomeRead } from "./response.ts";

export const kernelProtocolVersion = "0.6";
/** An HTTP 503 or instance precondition failure can be recovered by reconnecting a reader. */
export class KernelEndpointUnavailableError extends LoomError {}
export const kernelServiceInfoSchema = z.object({
  instanceId: z.uuid(),
  dataDir: z.string().min(1),
  port: z.int().min(1).max(65535),
  kernelVersion: z.string().min(1),
  // Earlier development hosts advertised an integer. Identify them before dispatch.
  protocolVersion: z.union([z.string().min(1), z.int()]),
  globalModulesDir: z.string().optional(),
});
export type KernelServiceInfo = Omit<
  z.infer<typeof kernelServiceInfoSchema>,
  "protocolVersion"
> & { protocolVersion: typeof kernelProtocolVersion };
export type LoomSelection = LoadLoomInput | LocalLoomSelection;
export type { SettingsScope };

type RunId = { readonly runId: string };
type Missing = { readonly status: "not-found" };
type Call<Input, Result> = { input: Input; result: Result };

export interface KernelOperations {
  loadLoom: Call<LoomSelection, LoadedLocalLoom | LoadedLoom>;
  acquireLoom: Call<AcquireLoomInput, LoadedLoom>;
  listLooms: Call<ListLoomsOptions, readonly LoomListEntry[]>;
  startRun: Call<StartRunInput, RunId>;
  state: Call<RunId, Missing | { status: "found"; snapshot: RunStateSnapshot }>;
  result: Call<RunId, RunOutcomeRead>;
  locateRunFile: Call<RunId & { readonly path: string }, RunFileLocation>;
  history: Call<
    RunId,
    Missing | { status: "found"; entries: readonly HistorySummary[] }
  >;
  runs: Call<RunQuery & { active?: boolean }, Page<RunSummary>>;
  question: Call<
    { questionId: string },
    Missing | ({ status: "found"; question: Question } & RunId)
  >;
  answer: Call<{ questionId: string; answer: AskSubmission }, SubmissionResult>;
  cancel: Call<
    RunId,
    | Missing
    | { status: "requested" | "already-requested" | "finalizing" | "ended" }
  >;
  resume: Call<RunId, RunId>;
  getSettings: Call<SettingsScope, LoomSettings>;
  effectiveSettings: Call<SettingsScope, EffectiveModels>;
  setSettings: Call<
    SettingsScope & { settings: LoomSettings },
    { status: "saved" }
  >;
  stop: Call<
    { force: boolean },
    { status: "stopped" | "confirmation-required" }
  >;
}
