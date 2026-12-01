export {
  createToolScope,
  type ToolScope,
  type ToolScopeOptions,
} from "./tools/scope.ts";
export type { CleanupFailure } from "./tools/fs.ts";
export {
  Interactions,
  type Interaction,
  type SubmissionResult,
} from "./tools/interactions.ts";
export { openStore } from "./store/sqlite.ts";
export { openKernelData, type KernelData } from "./data.ts";
export {
  openKernel,
  type KernelRuntime,
  type RuntimeOptions,
  type ObserveRunOptions,
} from "./runtime.ts";
export { RunInterruptedError } from "./runs/contracts.ts";
export {
  applyRunStateUpdate,
  RunStateGapError,
  type RunState,
  type RunStateChange,
  type RunStateSnapshot,
  type RunStateUpdate,
  type RunExecutionState,
} from "./runs/state-view.ts";
export type { ObserveRunStateOptions } from "./runs/state-view.ts";
export type {
  RunJournalDetail,
  RunJournalQuery,
  RunJournalSummary,
} from "./runs/journal-view.ts";
export type {
  StartRunInput,
  RunRecord,
  RunSummary,
  RunPhase,
  RunQuery,
  RunEvent,
  RunInteraction,
  AuthorizationRequest,
  AuthorizationAnswer,
  InputResources,
  WorkflowProgress,
} from "./runs/contracts.ts";
export {
  LoomError,
  type LoomErrorData,
  type LoomErrorOptions,
  type LoomErrorType,
} from "./errors.ts";
export {
  runResultSchema,
  type RunResult,
  type RunResultRead,
  type ArtifactRef,
  type OutputIssue,
  type RunFile,
} from "./runs/result.ts";
export type { DataOptions } from "./paths.ts";
export type { StoreHandle } from "./store/contracts.ts";
export type { PageOptions, Page } from "./persistence/pagination.ts";
export type {
  InstallationInput,
  Installation,
  LoomBinding,
  LocalLoomBinding,
  NpmLoomBinding,
  LoomInputDescription,
  LoadedLocalLoom,
  LoadedLoom,
  LoomListEntry,
  ListLoomsOptions,
  LoadLoomInput,
} from "./installations/contracts.ts";
export type {
  CreateExecution,
  ExecutionAssociation,
  CompleteExecution,
  ExecutionCompletion,
  ExecutionRecord,
  ExecutionQuery,
  ExecutionEvent,
  ExecutionResult,
  ExecutionContextInfo,
  ExecutionMetadata,
  AgentFacts,
  AgentToolCall,
} from "./executions/contracts.ts";
