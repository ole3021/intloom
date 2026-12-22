import { z } from "zod";
import { pathToFileURL } from "node:url";
import { fromErrorData, LoomError, toErrorData } from "../../errors.ts";

import { callAgent, type WorkerBindings } from "../agent/call.ts";
import { callCode, prepareCall } from "../call.ts";
import {
  createAnswerSchema,
  describeQuestion,
  migrationSchema,
  workflowNodeAt,
  type KeyValueStorage,
} from "@intloom/loom-sdk/framework";
import { isDeepStrictEqual } from "node:util";
import { validateSubmission } from "../../tools/interactions.ts";
import { executionContext } from "../context.ts";
import {
  beginResultSchema,
  bindingSchema,
  migrationBindingSchema,
  Peer,
} from "./protocol.ts";
import { callWorkflow } from "../workflow.ts";
import { getRuntimeInfo } from "../runtime-info.ts";
import type { ExecutionMetadata } from "../contracts.ts";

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
let metadata: ExecutionMetadata | undefined;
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
    const { result, accepted, apply } = await execution.questions.prepare(
      questionId,
      answer,
    );
    await peer.request("answer.confirm", {
      submissionId,
      result,
      ...(accepted && { accepted }),
    });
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
  const binding = z
    .discriminatedUnion("mode", [bindingSchema, migrationBindingSchema])
    .parse(await peer.request("ready", {}));
  try {
    signal.throwIfAborted();
    if (binding.mode === "migration") {
      const { reference } = binding;
      const exports = await import(pathToFileURL(reference.module).href);
      const { up, validate } = migrationSchema.parse(exports[reference.export]);
      const store: KeyValueStorage = {
        get: (key) => peer.request("store.get", { key }),
        set: (key, value) => peer.request("store.set", { key, value }),
        delete: (key) => peer.request("store.delete", { key }),
        list: (options = {}) => peer.request("store.list", options),
      };
      await up(store);
      await peer.request("store.validate", {});
      if (
        validate &&
        (await validate({ get: store.get, list: store.list })) !== true
      )
        throw new LoomError("validation", "Shared Store validation failed");
      await peer.request("done", { validated: true });
      process.exit(0);
    }
    if (binding.validation) {
      const { pending, submission } = binding.validation;
      const { entry } = await prepareCall(binding);
      const node =
        entry.kind === "workflow" &&
        binding.workflow?.stepPath &&
        workflowNodeAt(entry.value.steps, binding.workflow.stepPath);
      const request =
        node &&
        "component" in node &&
        node.component.kind === "ask" &&
        node.component.request;
      if (
        !request ||
        typeof request === "function" ||
        !(request.schema instanceof z.ZodType) ||
        !isDeepStrictEqual(describeQuestion(request), pending.question)
      )
        throw new LoomError(
          "load",
          "Workflow question no longer matches its definition",
        );
      const checked = await validateSubmission(
        pending,
        submission,
        createAnswerSchema(request),
      );
      await peer.request("question.validated", checked);
      process.exit(0);
    }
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
                  ready.executionId,
                  signal,
                );
                return {
                  executionId: ready.executionId,
                  input: ready.input,
                  execution,
                  metadata,
                };
              },
            );
    if (!completion) process.exit(0);
    if (completion.result.status !== "succeeded")
      controller.abort(fromErrorData(completion.result.error));
    await peer.request("done", completion);
  } catch (cause) {
    const error =
      cause instanceof LoomError
        ? cause
        : new LoomError(
            "internal",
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
