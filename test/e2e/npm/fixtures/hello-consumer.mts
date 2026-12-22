import type {
  ExecutionRecord,
  KernelServer,
} from "@intloom/kernel/diagnostics";
import hello from "@intloom/hello-loom";
import type greeting from "@intloom-fixture/greeting";
import * as kernel from "@intloom/kernel";
import { helloInputSchema } from "@intloom/hello-loom";
import { LoomError, type ExecutionMetadata } from "@intloom/kernel";
import {
  kernelProtocolVersion,
  providerConfigSchema,
  type RunExecution,
  type RunOutcomeRead,
  type RunEffort,
} from "@intloom/kernel/protocol";
import {
  agent,
  type CodeApi,
  type FileApi,
  type ProcessApi,
  type StorageApi,
  type UserApi,
  type InputHints,
  type ModelPurpose,
} from "@intloom/loom-sdk";
import type { KernelClient } from "@intloom/kernel/client";
import type {
  CheckedEntry,
  CodeContext,
  ExecInput,
  ExecOutput,
  RuntimeInfo,
  WorkflowStep,
  LoomDeclaration,
} from "@intloom/loom-sdk/framework";
import {
  loomDeclarationSchema,
  modelPurposeSchema,
  toJsonSchema,
} from "@intloom/loom-sdk/framework";

const purposes: readonly ModelPurpose[] = modelPurposeSchema.options;
for (const modelPurpose of purposes) {
  const purpose: kernel.ModelPurpose = modelPurpose;
  agent({
    instructions: "Review",
    modelPurpose: purpose,
    modelOptions: { reasoningEffort: "medium" },
  });
}
// @ts-expect-error Reasoning effort is separate from the model purpose.
agent({ instructions: "Review", modelPurpose: "reasoning_high" });

agent({
  instructions: "Review",
  // @ts-expect-error Only portable levels are valid author suggestions.
  modelOptions: { reasoningEffort: "max" },
});

export async function previewEffort(client: KernelClient, directory: string) {
  const reasoningEffort: RunEffort = {
    all: { mode: "author" },
    steps: {
      review: { mode: "fixed", value: "max" },
      draft: { mode: "service_default" },
    },
  };
  const { effortPlan } = await client.call("resolveLoom", {
    directory,
    reasoningEffort,
  });
  return effortPlan?.map((entry) => entry.effective.value);
}

const entry: CheckedEntry<typeof hello> = hello;
const component: WorkflowStep["component"] = entry.component;
const hints: InputHints<typeof helloInputSchema> = hello.inputHints;
const declaration: LoomDeclaration = loomDeclarationSchema.parse({
  loomProtocol: "0.8",
  name: "Greeting",
  entry: "./main.ts",
});
const config: kernel.ProviderConfig = providerConfigSchema.parse({
  name: "Local",
});
void [component, hints, declaration, config, toJsonSchema(helloInputSchema)];
const parsed: ExecInput<typeof hello.component> = helloInputSchema.parse({
  nickname: " Ada ",
});
const output: ExecOutput<typeof hello.component> = parsed.nickname;
const starterInput: ExecInput<typeof greeting> = { prompt: "Ada" };
const starterOutput: ExecOutput<typeof greeting> = "Hello, Ada!";
// @ts-expect-error The generated Code accepts the default Loom input, not a numeric prompt.
const invalidStarter: ExecInput<typeof greeting> = { prompt: 42 };
// @ts-expect-error The public nickname remains a string in emitted declarations.
const invalid: ExecInput<typeof hello.component> = { nickname: 42 };
void [output, invalid, starterInput, starterOutput, invalidStarter];

export function runtimeInfo(context: CodeContext): RuntimeInfo {
  const api: CodeApi = context;
  const operations: [FileApi, ProcessApi, StorageApi, UserApi] = [
    api.fs,
    api.process,
    api.storage,
    api.user,
  ];
  const id: string = context.executionId;
  void [operations, id];
  return context.runtime;
}

export async function readOutcome(
  client: KernelClient,
  runId: string,
): Promise<RunOutcomeRead> {
  const supported: "0.18" = kernelProtocolVersion;
  const connected: typeof supported = client.info.protocolVersion;
  void connected;
  const state = await client.call("state", { runId });
  if (state.status === "found") {
    const { executions, agentExecutionCount } = state.snapshot.state;
    if (agentExecutionCount) {
      const execution: kernel.ExecutionState = executions[0];
      const detail = await client.call("historyDetail", {
        runId,
        executionId: execution.executionId,
      });
      if (detail.status === "found" && "execution" in detail) {
        const record: RunExecution = detail.execution;
        const conclusion: kernel.ExecutionConclusion | undefined =
          record.completion?.result;
        void conclusion;
      }
    }
    const question = state.snapshot.state.recordedQuestions?.[0];
    if (question)
      await client.call("question", { questionId: question.questionId });
  }
  const page = await client.call("runs", { text: "review" });
  const hit = page.entries[0]?.hits?.[0];
  if (hit?.source === "receipt" && hit.historyId) {
    const read = await client.call("historyDetail", {
      runId,
      historyId: hit.historyId,
    });
    if (read.status === "found" && "entry" in read) void read.entry.data;
  }
  // @ts-expect-error A detail request needs exactly one selector.
  void client.call("historyDetail", {
    runId,
    historyId: 1,
    executionId: runId,
  });
  return client.call("result", { runId });
}

export async function executionInfo(
  runtime: KernelServer,
  executionId: string,
): Promise<ExecutionMetadata | undefined> {
  const record: ExecutionRecord | undefined =
    await runtime.getExecution(executionId);
  return record?.metadata;
}

export async function consume(runtime: KernelServer) {
  // @ts-expect-error Low-level diagnostics have their own entry point.
  void kernel.startServer;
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
  const { loom, input }: kernel.ResolvedLocalLoom = await runtime.resolveLoom({
    directory: "./build",
  });
  const local: kernel.LocalBuildBinding = loom;
  const named: kernel.ResolvedLoom = await runtime.resolveLoom({
    name: local.name,
  });
  const binding: kernel.NamedLoomBinding = named.loom;
  void [binding, named.requiredPurposes, named.missingPurposes];
  if (!input) throw new Error("Expected a single Loom entry");
  // @ts-expect-error Hosts load an existing package; they cannot register a copy.
  void runtime.registerInstallation;
  // @ts-expect-error The host has no catalog of package copies.
  void runtime.getInstallation;
  // @ts-expect-error Execution creation belongs to the running component invocation.
  void runtime.createExecution;
  // @ts-expect-error Only Kernel can complete an invocation.
  void runtime.completeExecution;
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
    if (item.type === "agent-receipt") {
      const requested: string | undefined = item.effort?.requested;
      const reported: string | undefined = item.effort?.reported;
      const reasoning: number | undefined = item.usage?.reasoningTokens;
      void [requested, reported, reasoning];
    }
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

export async function consumeEmbedded(
  directory: string,
  options: kernel.KernelOptions = {},
) {
  const application = await kernel.openKernel(options);
  try {
    const { loom } = await application.call("resolveLoom", { directory });
    const receipt = await application.call("startRun", {
      loom,
      input: { nickname: "Ada" },
    });
    return await application.call("receipt", { requestId: receipt.requestId });
  } finally {
    await application.close();
  }
}
