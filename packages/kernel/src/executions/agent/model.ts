import type { AgentConfig } from "@mastra/core/agent";
import { z } from "zod";
import {
  responseMetadata,
  summarizeReasoning,
} from "../../providers/openai/metadata.ts";
import { LoomError } from "../../errors.ts";
import { assertJsonValue } from "../../persistence/json.ts";
import { agentFactsSchema, type AgentAdapter } from "../contracts.ts";

const responsesTextPartSchema = z.object({
  providerOptions: z.object({
    openai: z.object({
      itemId: z.string(),
      phase: z.enum(["commentary", "final_answer"]),
    }),
  }),
});
const response = z.object({
  modelId: z.string().optional(),
  body: responseMetadata.optional(),
});
const finish = z.object({
  output: z.object({
    usage: agentFactsSchema.shape.usage.unwrap().strip().optional(),
  }),
});

export function createAgentAdapter(
  model: AgentConfig["model"],
  id: string,
): AgentAdapter {
  return async (request, signal, invokeTool, recordReceipt, requestStarted) => {
    signal.throwIfAborted();
    const toolAbort = new AbortController();
    let toolFailure: LoomError | undefined;
    try {
      const { Agent } = await import("@mastra/core/agent");
      const { Mastra } = await import("@mastra/core/mastra");
      let tools: AgentConfig["tools"];
      if (request.tools?.length) {
        if (!invokeTool)
          throw new LoomError(
            "internal",
            "No Agent tool executor is available",
          );
        const { createTool } = await import("@mastra/core/tools");
        tools = Object.fromEntries(
          request.tools.map(({ name, description, parameters }) => [
            name,
            createTool({
              id: name,
              description,
              inputSchema: parameters,
              async execute(input) {
                try {
                  assertJsonValue(input);
                  const result = await invokeTool(name, input);
                  return result.status === "rejected"
                    ? { error: "Invalid tool arguments" }
                    : result.value === undefined
                      ? { ok: true }
                      : result.value;
                } catch (error) {
                  toolFailure ??=
                    error instanceof LoomError
                      ? error
                      : new LoomError("execution", "Agent tool call failed");
                  toolAbort.abort(toolFailure);
                  throw new Error("Agent tool call failed");
                }
              },
            }),
          ]),
        );
      }
      signal.throwIfAborted();
      let started = 0;
      const agent = new Agent({
        id: "loom",
        name: "Loom Agent",
        instructions: request.instructions,
        model,
        maxRetries: 0,
        // onStepFinish runs after tools, which may fail or wait for an answer.
        inputProcessors: [
          {
            id: "model-receipts",
            processLLMRequest() {
              requestStarted?.();
              started = performance.now();
            },
            processLLMResponse({ chunks, rawResponse, model }) {
              const info = response.safeParse(rawResponse).data;
              const usage = finish.safeParse(
                chunks.find((chunk) => chunk.type === "finish")?.payload,
              ).data?.output.usage;
              // Mastra normalizes absent reasoning counts to zero.
              const counts = {
                inputTokens: info?.body?.inputTokens ?? usage?.inputTokens,
                outputTokens: info?.body?.outputTokens ?? usage?.outputTokens,
                totalTokens: info?.body?.totalTokens ?? usage?.totalTokens,
                reasoningTokens: info?.body?.reasoningTokens,
              };
              const reportedEffort = info?.body?.reportedEffort;
              recordReceipt?.({
                model: info?.modelId || model.modelId || id,
                modelMs: Math.round(performance.now() - started),
                ...(reportedEffort && { reportedEffort }),
                ...(Object.values(counts).some(
                  (count) => count !== undefined,
                ) && { usage: counts }),
              });
            },
          },
        ],
        ...(tools === undefined ? {} : { tools }),
      });
      const mastra = new Mastra({ agents: { loom: agent }, logger: false });
      const prepared = mastra.getAgent("loom");
      const options = {
        maxSteps: tools === undefined ? 1 : 5,
        abortSignal:
          tools === undefined
            ? signal
            : AbortSignal.any([signal, toolAbort.signal]),
      };
      const reply = await prepared.generate(request.prompt, options);
      const { inputTokens, outputTokens, totalTokens } =
        reply.totalUsage ?? reply.usage ?? {};
      // This adapter can normalize missing reasoning counts to zero.
      const { reportedEffort, reasoningTokens } = summarizeReasoning(
        reply.steps.map(
          (step) => responseMetadata.safeParse(step.response?.body).data,
        ),
      );
      const usage = {
        ...(inputTokens === undefined ? {} : { inputTokens }),
        ...(outputTokens === undefined ? {} : { outputTokens }),
        ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
        ...(totalTokens === undefined ? {} : { totalTokens }),
      };
      const facts = {
        ...agentFactsSchema.parse({
          model: reply.response?.modelId || id,
          ...(Object.keys(usage).length ? { usage } : {}),
        }),
        ...(reportedEffort && { reportedEffort }),
      };
      signal.throwIfAborted();
      if (toolFailure) throw toolFailure;
      if (reply.finishReason === "aborted")
        throw new LoomError("cancelled", "Agent invocation aborted");
      if (tools !== undefined && reply.finishReason === "tool-calls")
        throw new LoomError(
          "execution",
          "Agent reached its model step limit before a final result",
        );
      // The aggregate text can include commentary from earlier tool rounds.
      const final =
        reply.finishReason === "stop" ? reply.steps.at(-1) : undefined;
      let text = final?.text;
      if (final) {
        // Responses can label commentary and final answer items within the same step.
        const parts = final.content.flatMap((part) =>
          part.type === "text"
            ? [
                {
                  text: part.text,
                  message:
                    responsesTextPartSchema.safeParse(part).data
                      ?.providerOptions.openai,
                },
              ]
            : [],
        );
        const answerId = parts
          .filter(({ message }) => message?.phase === "final_answer")
          .at(-1)?.message?.itemId;
        if (
          answerId !== undefined ||
          parts.some(({ message }) => message?.phase === "commentary")
        ) {
          const selected = parts.filter(({ message }) =>
            answerId === undefined
              ? message === undefined
              : message?.phase === "final_answer" &&
                message.itemId === answerId,
          );
          text = selected.length
            ? selected.map((part) => part.text).join("")
            : undefined;
        }
      }
      if (text === undefined)
        throw new LoomError(
          "execution",
          "Agent did not return a complete final response",
          { details: { stage: "output" } },
        );
      return { text, facts };
    } catch (error) {
      signal.throwIfAborted();
      if (toolFailure) throw toolFailure;
      if (error instanceof LoomError) throw error;
      // The adapter's errors can include the provider response or request settings.
      throw new LoomError("execution", "Agent model call failed", {
        info: "Check the configured model and its availability.",
      });
    }
  };
}
