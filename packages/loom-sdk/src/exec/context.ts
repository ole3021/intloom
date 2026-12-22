import type { FileTools } from "../tools/fs.ts";
import type { UserTools } from "../tools/user.ts";
import type { ProcessTools } from "../tools/process.ts";
import type { StorageTools } from "../tools/storage.ts";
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

export interface ExecutionRuntimeInfo {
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

export interface CodeTools {
  readonly signal: AbortSignal;
  readonly fs: FileTools;
  readonly process: ProcessTools;
  readonly user: UserTools;
  readonly storage: StorageTools;
}

export type CodeContext = ExecutionInfo &
  CodeTools & {
    readonly exeId: string;
    readonly kernel: KernelInfo;
    readonly loom: LoomInfo;
    readonly runtime: ExecutionRuntimeInfo;
  };
