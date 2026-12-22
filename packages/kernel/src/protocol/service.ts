import type { RunEffort } from "./effort.ts";
import type {
  ProjectRequest,
  ProjectResult,
} from "../installations/project-contracts.ts";
import type {
  purposeSchema,
  PackageIdentity,
} from "@intloom/loom-sdk/framework";
import type {
  ProviderCatalog,
  ProviderInfo,
  ModelRef,
  providerQuery,
  saveInput,
  removeInput,
} from "../providers/contracts.ts";
import { z } from "zod";
import { digest, upgradeReportSchema } from "./control.ts";
import { LoomError } from "../errors.ts";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import type {
  LoadedLocalLoom,
  LoadedLoom,
  LoadLoomInput,
  ListLoomsOptions,
  LoomListEntry,
  AcquireLoomInput,
  UpgradeLoomInput,
  LoomUpgrade,
  LocalLoomSelection,
  InstallLoomInput,
  LoomInstallation,
  StoreStatus,
} from "../installations/contracts.ts";
import type { Page } from "../persistence/pagination.ts";
import type {
  Question,
  RunQuery,
  RunPage,
  StartRunInput,
} from "../runs/contracts.ts";
import type {
  HistoryPageOptions,
  HistorySummary,
  RunHistoryEntry,
} from "../runs/history/view.ts";
import type { RunExecution } from "../executions/contracts.ts";
import type {
  LoomSettings,
  EffectiveModels,
  resumePreviewSchema,
  SettingsScope,
} from "./settings.ts";
import type { SubmissionResult } from "../tools/interactions.ts";
import type { RunStateSnapshot } from "./event.ts";
import type { RunFileLocation, RunOutcomeRead } from "./response.ts";

export const kernelProtocolVersion = "0.16";
/** An HTTP 503 or instance precondition failure can be recovered by reconnecting a reader. */
export class KernelEndpointUnavailableError extends LoomError {}
export const kernelServiceInfoSchema = z.object({
  instanceId: z.uuid(),
  dataDir: z.string().min(1),
  port: z.int().min(1).max(65535),
  kernelVersion: z.string().min(1),
  controlVersion: z.int().positive().optional(),
  runtimeId: digest.optional(),
  buildId: digest.optional(),
  upgrade: upgradeReportSchema.optional(),
  // Earlier development hosts advertised an integer. Identify them before dispatch.
  protocolVersion: z.union([z.string().min(1), z.int()]),
  globalModulesDir: z.string().optional(),
  supportsLoomUpgrade: z.boolean().optional(),
  accepting: z.boolean().optional(),
});
export type KernelEndpoint = z.infer<typeof kernelServiceInfoSchema>;
export type KernelServiceInfo = Omit<KernelEndpoint, "protocolVersion"> & {
  protocolVersion: typeof kernelProtocolVersion;
};
export type LoomSelection = LoadLoomInput | LocalLoomSelection;
export type { SettingsScope };

type RunId = { readonly runId: string };
type Missing = { readonly status: "not-found" };
type Call<Input, Result> = { input: Input; result: Result };

export type HistoryDetailInput = RunId &
  (
    | { readonly historyId: number; readonly exeId?: never }
    | { readonly exeId: string; readonly historyId?: never }
  );
export type HistoryDetailRead =
  | Missing
  | { status: "found"; entry: RunHistoryEntry }
  | { status: "found"; execution: RunExecution };

export interface KernelOperations {
  project: Call<ProjectRequest, ProjectResult>;
  providerCatalog: Call<Record<string, never>, ProviderCatalog>;
  listProviders: Call<z.input<typeof providerQuery>, ProviderInfo[]>;
  saveProvider: Call<z.input<typeof saveInput>, ProviderInfo>;
  removeProvider: Call<z.input<typeof removeInput>, { status: "removed" }>;
  setModel: Call<
    SettingsScope & {
      purpose: z.infer<typeof purposeSchema>;
      model: ModelRef | null;
    },
    { status: "saved" }
  >;
  loadLoom: Call<LoomSelection, LoadedLocalLoom | LoadedLoom>;
  acquireLoom: Call<AcquireLoomInput, LoadedLoom>;
  listInstallations: Call<{ name?: string }, readonly LoomInstallation[]>;
  installLoom: Call<InstallLoomInput, LoomInstallation>;
  useLoom: Call<PackageIdentity, LoomInstallation>;
  removeLoom: Call<PackageIdentity, PackageIdentity>;
  migrateLoom: Call<{ loom: StartRunInput["loom"] }, StoreStatus>;
  upgradeLoom: Call<UpgradeLoomInput, LoomUpgrade>;
  listLooms: Call<ListLoomsOptions, readonly LoomListEntry[]>;
  startRun: Call<StartRunInput, RunId & { readonly requestId: string }>;
  receipt: Call<
    { requestId: string },
    Missing | ({ status: "found"; requestId: string } & RunId)
  >;
  retryFinalization: Call<RunId, RunId>;
  pause: Call<RunId, RunId>;
  abandonResume: Call<RunId & { confirmed: true }, RunId>;
  state: Call<RunId, Missing | { status: "found"; snapshot: RunStateSnapshot }>;
  result: Call<RunId, RunOutcomeRead>;
  locateRunFile: Call<RunId & { readonly path: string }, RunFileLocation>;
  history: Call<
    RunId & HistoryPageOptions,
    Missing | ({ status: "found" } & Page<HistorySummary>)
  >;
  historyDetail: Call<HistoryDetailInput, HistoryDetailRead>;
  runs: Call<RunQuery & { active?: boolean }, RunPage>;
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
  previewResume: Call<
    RunId & { reasoningEffort?: RunEffort | null },
    z.infer<typeof resumePreviewSchema>
  >;
  resume: Call<
    RunId & {
      reasoningEffort?: RunEffort | null;
      env?: Readonly<Record<string, string>>;
    },
    RunId
  >;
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
