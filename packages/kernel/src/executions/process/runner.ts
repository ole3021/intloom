import { z } from "zod";
import { fromErrorData, LoomError, toErrorData } from "../../errors.ts";
import { modelPurpose, type ModelPurpose } from "../../settings.ts";
import { callAgent, type WorkerBindings } from "../agent/call.ts";
import { callCode, describeInput, prepareCall } from "../call.ts";
import { executionContext } from "../context.ts";
import { beginResultSchema, bindingSchema, Peer } from "./protocol.ts";
import { callWorkflow } from "../workflow.ts";
import { getRuntimeInfo } from "../runtime-info.ts";
import type { ExeMetadata } from "../contracts.ts";

const controller = new AbortController();
const signal = controller.signal;
let execution: ReturnType<typeof executionContext> | undefined;
let invokeTool: Parameters<WorkerBindings["bindTool"]>[0];
const worker: WorkerBindings = {
  bindContext: (context) => {
    execution = context;
  },
  bindTool: (handler) => {
    invokeTool = handler;
  },
};
let metadata: ExeMetadata | undefined;
const answerSchema = z.strictObject({
  questionId: z.uuid(),
  submissionId: z.uuid(),
  answer: z.unknown(),
});
const peer = new Peer(
  (message) =>
    new Promise<void>((resolve, reject) => {
      if (!process.connected || !process.send) {
        reject(new Error("Scheduling host disconnected"));
        return;
      }
      process.send(message, (error: Error | null) =>
        error ? reject(error) : resolve(),
      );
    }),
  async (operation, data) => {
    if (operation === "agent.tool" && invokeTool) return invokeTool(data);
    if (operation !== "answer" || !execution)
      throw new Error(`Unexpected host request: ${operation}`);
    const { questionId, submissionId, answer } = answerSchema.parse(data);
    const { result, apply } = await execution.questions.prepare(
      questionId,
      answer,
    );
    await peer.request("answer.confirm", { submissionId, result });
    apply();
  },
  () => process.exit(1),
  (reason) => controller.abort(new LoomError("cancelled", reason)),
);

function unhandled(cause: unknown) {
  if (signal.aborted) return;
  const error = new LoomError("execution", "Unhandled Code failure", {
    cause,
    details: { stage: "fn" },
  });
  controller.abort(error);
  void peer.request("stop", toErrorData(error)).catch(() => {});
}
process.on("message", (message) => peer.receive(message));
process.on("disconnect", () => {
  controller.abort(new LoomError("cancelled", "Scheduling host disconnected"));
  peer.close();
  process.exit(1);
});
process.on("unhandledRejection", unhandled);
process.on("uncaughtException", unhandled);

try {
  const binding = bindingSchema.parse(await peer.request("ready", {}));
  try {
    signal.throwIfAborted();
    if (binding.mode === "inspect") {
      const { entry, inputSchema } = await prepareCall(binding);
      const components =
        entry.kind === "workflow"
          ? entry.value.steps.map((step) => step.exec)
          : [entry.value];
      const requiredModels = new Set<ModelPurpose>();
      for (const component of components) {
        if (component.kind === "agent")
          requiredModels.add(modelPurpose(component.thinking));
      }
      await peer.request("inspected", {
        input: describeInput(
          inputSchema,
          binding.inputSchema ? "custom" : "default",
        ),
        requiredModels: [...requiredModels],
        ...(entry.kind === "workflow" && {
          steps: entry.value.steps.map((step) => step.name),
        }),
      });
    } else {
      const completion =
        binding.entry.kind === "workflow"
          ? await callWorkflow(binding, peer, signal, worker)
          : binding.entry.kind === "agent"
            ? await callAgent(binding, peer, signal, worker)
            : await callCode(
                binding,
                peer,
                signal,
                async (input, publicInput) => {
                  const ready = beginResultSchema.parse(
                    await peer.request("begin", {
                      kind: "code",
                      input,
                      ...(publicInput === undefined ? {} : { publicInput }),
                      runtime: getRuntimeInfo(),
                    }),
                  );
                  metadata = ready.metadata;
                  execution = executionContext(
                    peer,
                    binding,
                    ready.exeId,
                    signal,
                  );
                  return { input: ready.input, execution, metadata };
                },
              );
      if (completion.result.status !== "succeeded")
        controller.abort(fromErrorData(completion.result.error));
      await peer.request("done", completion);
    }
  } catch (cause) {
    const error =
      cause instanceof LoomError
        ? cause
        : new LoomError(
            binding.mode === "inspect" ? "load" : "internal",
            "Could not prepare or complete the Loom call",
            { cause },
          );
    controller.abort(error);
    await peer.request("done", {
      result: { status: "failed", error: toErrorData(error) },
      ...(metadata === undefined ? {} : { metadata }),
    });
  }
  process.exit(0);
} catch {
  process.stderr.write("Loom execution protocol failed\n");
  process.exit(1);
}
