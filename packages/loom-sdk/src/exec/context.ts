import type { WebApi } from "../tools/web.ts";
import type { FileApi } from "../tools/fs.ts";
import type { UserApi } from "../tools/user.ts";
import type { ProcessApi } from "../tools/process.ts";
import type { StorageApi } from "../tools/storage.ts";
import type { StepPath } from "./workflow/graph.ts";

export interface ExecutionInfo {
  readonly mode: "run";
  readonly runId: string;
  readonly entryId: string;
  readonly stepName?: string;
  readonly stepPath?: StepPath;
  readonly startedAt: string;
  readonly workDir: string;
  readonly tempDir: string;
}

export type AgentContext = ExecutionInfo & { readonly prompt: string };

export interface RuntimeInfo {
  readonly locale: string;
  readonly timeZone: string;
  readonly platform: string;
  readonly arch: string;
  readonly nodeVersion: string;
}

export interface KernelInfo {
  readonly version: string;
}

export interface LoomInfo {
  readonly name: string;
  readonly version: string;
  readonly loomProtocol: string;
}

export interface CodeApi {
  readonly signal: AbortSignal;
  readonly fs: FileApi;
  readonly web: WebApi;
  readonly process: ProcessApi;
  readonly user: UserApi;
  readonly storage: StorageApi;
}

export type CodeContext = ExecutionInfo &
  CodeApi & {
    readonly executionId: string;
    readonly kernel: KernelInfo;
    readonly loom: LoomInfo;
    readonly runtime: RuntimeInfo;
  };
