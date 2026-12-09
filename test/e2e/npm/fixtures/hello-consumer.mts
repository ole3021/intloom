import type hello from "@intloom-example/hello-loom";
import type greeting from "@intloom-fixture/greeting";
import * as kernel from "@intloom/kernel";
import { helloInputSchema } from "@intloom-example/hello-loom";
import {
  LoomError,
  type ExeMetadata,
  type KernelServer,
} from "@intloom/kernel";
import {
  kernelProtocolVersion,
  type RunOutcomeRead,
} from "@intloom/kernel/protocol";
import type { KernelClient } from "@intloom/kernel/client";
import type {
  CodeContext,
  ExecInput,
  ExecOutput,
  ExecutionRuntimeInfo,
} from "@intloom/loom-sdk/framework";

const parsed: ExecInput<typeof hello> = helloInputSchema.parse({
  nickname: " Ada ",
});
const output: ExecOutput<typeof hello> = parsed.nickname;
const starterInput: ExecInput<typeof greeting> = { prompt: "Ada" };
const starterOutput: ExecOutput<typeof greeting> = "Hello, Ada!";
// @ts-expect-error The generated Code accepts the default Loom input, not a numeric prompt.
const invalidStarter: ExecInput<typeof greeting> = { prompt: 42 };
// @ts-expect-error The public nickname remains a string in emitted declarations.
const invalid: ExecInput<typeof hello> = { nickname: 42 };
void [output, invalid, starterInput, starterOutput, invalidStarter];

export function runtimeInfo(context: CodeContext): ExecutionRuntimeInfo {
  return context.runtime;
}

export async function readOutcome(
  client: KernelClient,
  runId: string,
): Promise<RunOutcomeRead> {
  const supported: "0.6" = kernelProtocolVersion;
  const connected: typeof supported = client.info.protocolVersion;
  void connected;
  const state = await client.call("state", { runId });
  if (state.status === "found") {
    const question = state.snapshot.state.recordedQuestions?.[0];
    if (question)
      await client.call("question", { questionId: question.questionId });
  }
  return client.call("result", { runId });
}

export async function executionInfo(
  runtime: KernelServer,
  exeId: string,
): Promise<ExeMetadata | undefined> {
  return (await runtime.getExe(exeId))?.metadata;
}

export async function consume(runtime: KernelServer) {
  // @ts-expect-error There is one package-root entry for starting the server.
  void kernel.openKernel;
  // @ts-expect-error System queries belong to the server.
  void kernel.openKernelData;
  // @ts-expect-error Business KV is private to the executing Loom.
  void kernel.openStore;
  // @ts-expect-error Host tasks require a Run.
  void kernel.createToolScope;
  // @ts-expect-error Only stop() owns the local server lifetime.
  void runtime.close;
  // @ts-expect-error Business KV is only available within a Run.
  void runtime.getStore;
  // @ts-expect-error The host reads History, not the execution event log.
  void runtime.listEvents;
  // @ts-expect-error A subscription must resume from a snapshot cursor.
  runtime.subscribeRunState("id", {});
  const { loom, input } = await runtime.loadLoom({ directory: "./build" });
  // @ts-expect-error Hosts load an existing package; they cannot register a copy.
  void runtime.registerInstallation;
  // @ts-expect-error The host has no catalog of package copies.
  void runtime.getInstallation;
  // @ts-expect-error EXE creation belongs to the running component invocation.
  void runtime.createExe;
  // @ts-expect-error Only Kernel can complete an invocation.
  void runtime.completeExe;
  // @ts-expect-error A new Run needs an npm or explicit build binding.
  const unbound: Parameters<KernelServer["startRun"]>[0]["loom"] = {
    name: loom.name,
    version: loom.version,
  };
  void unbound;
  const { runId } = await runtime.startRun({
    loom,
    input: { nickname: "Ada" },
  });
  await runtime.waitRun(runId);
  const current: RunOutcomeRead = await runtime.getRunOutcome(runId);
  for (const summary of (await runtime.listRuns()).entries) {
    // @ts-expect-error Business inputs are available on getRun, not list rows.
    void summary.input;
  }
  if (current.status !== "ready" || current.outcome.runId !== runId)
    throw new Error("Unexpected result identity");
  const history = await runtime.listHistory(runId);
  for (const item of history) {
    if (item.type !== "boundary" || item.status !== "failed") continue;
    const detail = await runtime.getHistoryEntry(item.historyId);
    if (detail?.type === "boundary" && detail.data.outcome.status === "failed")
      throw new Error(detail.data.outcome.error.message);
  }
  const { error } = current.outcome;
  if (error)
    throw new LoomError(error.type, error.message, { info: error.info });
  return input.schema;
}
