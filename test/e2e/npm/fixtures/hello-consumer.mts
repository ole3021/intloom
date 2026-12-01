import type hello from "@intloom-example/hello-loom";
import { helloInputSchema } from "@intloom-example/hello-loom";
import {
  LoomError,
  type ExecutionMetadata,
  type KernelRuntime,
} from "@intloom/kernel";
import type {
  CodeContext,
  ExecInput,
  ExecOutput,
  ExecutionRuntimeInfo,
} from "@intloom/loom-sdk";

const parsed: ExecInput<typeof hello> = helloInputSchema.parse({
  nickname: " Ada ",
});
const output: ExecOutput<typeof hello> = parsed.nickname;
// @ts-expect-error The public nickname remains a string in emitted declarations.
const invalid: ExecInput<typeof hello> = { nickname: 42 };
void [output, invalid];

export function runtimeInfo(context: CodeContext): ExecutionRuntimeInfo {
  return context.runtime;
}

export async function executionInfo(
  runtime: KernelRuntime,
  executionId: string,
): Promise<ExecutionMetadata | undefined> {
  return (await runtime.getExecution(executionId))?.metadata;
}

export async function consume(runtime: KernelRuntime) {
  const { loom, input } = await runtime.loadLocalLoom({ directory: "./build" });
  const { runId } = await runtime.startRun({
    loom,
    input: { nickname: "Ada" },
  });
  const result = await runtime.waitRun(runId);
  const current = await runtime.getRunResult(runId);
  for (const summary of (await runtime.listRuns()).entries) {
    // @ts-expect-error Business inputs are available on getRun, not list rows.
    void summary.input;
  }
  if (current.status === "ready" && current.result.runId !== runId)
    throw new Error("Unexpected result identity");
  const journal = await runtime.listRunJournal(runId);
  for (const item of journal.entries) {
    if (item.type !== "boundary" || item.status !== "failed") continue;
    const detail = await runtime.getRunJournal(item.journalId);
    if (detail?.type === "boundary" && detail.data.outcome.status === "failed")
      throw new Error(detail.data.outcome.error.message);
  }
  const error =
    result.execution.status === "succeeded"
      ? undefined
      : result.execution.error;
  if (error)
    throw new LoomError(error.type, error.message, { info: error.info });
  return input.schema;
}
