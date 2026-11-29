import type { FileTools } from "../tools/fs.ts";
import type { KeyValueStorage } from "../tools/store.ts";
import type { UserTools } from "../tools/user.ts";
import type { ProcessTools } from "../tools/process.ts";
import type { StorageTools } from "../tools/storage.ts";

export type PatchId = `PCH-${string}`;

export type ExecutionInfo =
  | { readonly mode: "chat" }
  | {
      readonly mode: "run";
      readonly runId: string;
      readonly startedAt: string;
      readonly workDir: string;
      readonly tempDir: string;
    }
  | {
      readonly mode: "patch";
      readonly runId: string;
      readonly patchId: PatchId;
      readonly workDir: string;
      readonly tempDir: string;
    };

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
  readonly schemaVersion: string;
}

export interface CodeTools {
  readonly signal: AbortSignal;
  readonly fs: FileTools;
  readonly process: ProcessTools;
  readonly user: UserTools;
  readonly store: KeyValueStorage;
  readonly storage: StorageTools;
}

export type CodeContext = ExecutionInfo &
  CodeTools & {
    readonly kernel: KernelInfo;
    readonly loom: LoomInfo;
    readonly runtime: ExecutionRuntimeInfo;
  };
export type RunContext = Extract<CodeContext, { mode: "run" }>;
