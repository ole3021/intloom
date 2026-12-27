import { absolutePathSchema, type CodeApi } from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";
import { createFileTools, type CleanupFailure } from "./fs.ts";
import { Interactions, type PendingQuestion } from "./interactions.ts";
import { createWebTools, type WebOptions } from "./web.ts";
import { Processes } from "./processes.ts";
import type { RegisterProcess } from "../executions/process/spawn.ts";
import type { RunFile } from "../runs/result.ts";

export interface ToolScopeOptions {
  readonly tempDir: string;
  readonly signal?: AbortSignal;
  readonly web?: WebOptions;
  readonly onInteraction?: (question: PendingQuestion) => void;
  readonly env?: Readonly<Record<string, string>>;
  readonly onSave?: (file: RunFile) => void;
  readonly registerProcess?: RegisterProcess;
}

export interface ToolScope
  extends Pick<CodeApi, "signal" | "fs" | "process" | "user" | "web"> {
  readonly fs: ReturnType<typeof createFileTools>["tools"];
  readonly tempDir: string;
  readonly interactions: Interactions;
  readonly cleanupFailures: readonly CleanupFailure[];
  cancel(reason?: string): void;
  close(retainTemp?: boolean): Promise<readonly CleanupFailure[]>;
}

export function createBoundToolScope(options: ToolScopeOptions): ToolScope {
  const tempDir = absolutePathSchema.parse(options.tempDir);
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = (reason = "Execution cancelled") =>
    controller.abort(new LoomError("cancelled", reason));
  const abort = () =>
    cancel(
      options.signal?.reason instanceof Error
        ? options.signal.reason.message
        : String(options.signal?.reason ?? "Execution cancelled"),
    );
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener("abort", abort, { once: true });
  const processes = new Processes(signal, {
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.registerProcess && {
      registerProcess: options.registerProcess,
    }),
  });
  const interactions = new Interactions(signal, options.onInteraction);
  const files = createFileTools(signal, processes, options.onSave);
  let closing: Promise<readonly CleanupFailure[]> | undefined;
  return {
    signal,
    tempDir,
    fs: files.tools,
    web: createWebTools(signal, options.web),
    process: processes.tools,
    user: interactions.user,
    interactions,
    cancel,
    get cleanupFailures(): readonly CleanupFailure[] {
      return [...files.cleanupFailures];
    },
    close(retainTemp = false): Promise<readonly CleanupFailure[]> {
      closing ??= (async () => {
        cancel("Tool scope closed");
        options.signal?.removeEventListener("abort", abort);
        await processes.stop();
        await files.close(retainTemp ? tempDir : undefined);
        return [...files.cleanupFailures];
      })();
      return closing;
    },
  };
}
