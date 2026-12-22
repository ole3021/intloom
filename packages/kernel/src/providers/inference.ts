import { z } from "zod";
import { LoomError } from "../errors.ts";
import type {
  AgentObservation,
  AgentRequest,
  AgentToolInvoker,
} from "../executions/contracts.ts";
import type { ProviderConnection, ModelRef } from "./contracts.ts";
import { responseMetadata, summarizeReasoning } from "./openai/metadata.ts";
import { providerRequest } from "./http.ts";
import {
  billingHeaders,
  completed,
  subscriptionOptions,
  toolNamespace,
} from "./openai/inference.ts";

const fn = z.object({ name: z.string(), arguments: z.string() });
const chatSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string(),
        message: z.object({
          role: z.literal("assistant").default("assistant"),
          content: z.string().nullish(),
          reasoning_content: z.string().nullish(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                type: z.literal("function"),
                function: fn,
              }),
            )
            .nullish(),
        }),
      }),
    )
    .nonempty(),
});
const responsesSchema = z.object({
  status: z.string().optional(),
  output: z.array(z.looseObject({ type: z.string() })),
});
const callSchema = fn.extend({
  call_id: z.string(),
  namespace: z.string().optional(),
});
const messageSchema = z.object({
  phase: z.string().nullish(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

export async function generate(
  connection: ProviderConnection,
  ref: ModelRef,
  request: AgentRequest,
  token: string | undefined,
  invoke: AgentToolInvoker,
  report: (facts: AgentObservation) => void,
  requestStarted?: () => void,
) {
  const responses = connection.protocol === "responses";
  const subscription = connection.authMethod === "chatgpt_oauth";
  const effort = ref.options?.reasoningEffort;
  const tools = request.tools?.map((tool) =>
    responses
      ? { type: "function", ...tool, strict: false }
      : { type: "function", function: tool },
  );
  const dialogue: unknown[] = [
    ...(!responses ? [{ role: "system", content: request.instructions }] : []),
    { role: "user", content: request.prompt },
  ];
  const body = {
    model: ref.model,
    ...(responses
      ? {
          instructions: request.instructions,
          input: dialogue,
          store: false,
          ...(effort && { reasoning: { effort } }),
        }
      : { messages: dialogue, ...(effort && { reasoning_effort: effort }) }),
    ...(subscription ? subscriptionOptions(tools) : tools?.length && { tools }),
  };
  const headers = {
    "content-type": "application/json",
    ...billingHeaders(connection),
  };
  const endpoint =
    connection.baseUrl.replace(/\/+$/, "") +
    (responses ? "/responses" : "/chat/completions");
  const totals: NonNullable<AgentObservation["usage"]> = {};
  const rounds: z.infer<typeof responseMetadata>[] = [];
  const limit = tools?.length ? 5 : 1;
  for (let step = 0; step < limit; step++) {
    requestStarted?.();
    const started = performance.now();
    const response = await providerRequest(endpoint, token, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const raw: unknown = subscription
      ? await completed(response)
      : await response.json();
    const info = responseMetadata.parse(raw);
    rounds.push(info);
    const { reportedEffort, reasoningTokens } = summarizeReasoning(rounds);
    for (const key of ["inputTokens", "outputTokens", "totalTokens"] as const) {
      const value = info[key];
      if (value !== undefined) totals[key] = (totals[key] ?? 0) + value;
    }
    if (reasoningTokens === undefined) delete totals.reasoningTokens;
    else totals.reasoningTokens = reasoningTokens;
    const facts = {
      model: info.model ?? ref.model,
      ...(reportedEffort && { reportedEffort }),
      ...(Object.keys(totals).length && { usage: { ...totals } }),
    };
    const { model, reportedEffort: level, ...usage } = info;
    report({
      model: model ?? ref.model,
      modelMs: Math.round(performance.now() - started),
      ...(level && { reportedEffort: level }),
      usage,
    });
    let text: string | undefined;
    const calls: { name: string; id: string; args: string }[] = [];
    if (responses) {
      const result = responsesSchema.parse(raw);
      if (result.status && result.status !== "completed")
        throw new LoomError("execution", "Provider response did not complete");
      // Stateless requests must replay both tool calls and prior reasoning items.
      dialogue.push(...result.output);
      let finalAnswer: string | undefined;
      for (const item of result.output) {
        if (item.type === "function_call") {
          const call = callSchema.parse(item);
          if (call.namespace && call.namespace !== toolNamespace)
            throw new LoomError("execution", "Unknown tool namespace");
          calls.push({
            id: call.call_id,
            name: call.name,
            args: call.arguments,
          });
        } else if (item.type === "message") {
          const message = messageSchema.parse(item);
          if (message.phase === "commentary") continue;
          const parts = message.content.filter(
            (part) => part.type === "output_text" && part.text !== undefined,
          );
          if (!parts.length) continue;
          const content = parts.map((part) => part.text).join("");
          if (message.phase === "final_answer") finalAnswer = content;
          else text = (text ?? "") + content;
        }
      }
      text = finalAnswer ?? text;
    } else {
      const choice = chatSchema.parse(raw).choices[0];
      if (!choice)
        throw new LoomError("execution", "Provider returned no choices");
      const { message, finish_reason: reason } = choice;
      if (reason === "tool_calls") {
        dialogue.push(message);
        for (const tool of message.tool_calls ?? [])
          calls.push({
            id: tool.id,
            name: tool.function.name,
            args: tool.function.arguments,
          });
      } else if (reason === "stop") text = message.content ?? undefined;
    }
    if (!calls.length) {
      if (text === undefined)
        throw new LoomError(
          "execution",
          "Agent did not return a complete final response",
          { details: { stage: "output" } },
        );
      return { text, facts };
    }
    if (step + 1 === limit) break;
    for (const call of calls) {
      if (!request.tools?.some((tool) => tool.name === call.name))
        throw new LoomError("execution", "Provider requested an unknown tool");
      const input = z.json().parse(JSON.parse(call.args));
      const result = await invoke(call.name, input);
      const content = JSON.stringify(
        result.status === "rejected"
          ? { error: "Invalid tool arguments" }
          : result.value === undefined
            ? { ok: true }
            : result.value,
      );
      dialogue.push(
        responses
          ? { type: "function_call_output", call_id: call.id, output: content }
          : { role: "tool", tool_call_id: call.id, content },
      );
    }
  }
  throw new LoomError(
    "execution",
    "Agent reached its model step limit before a final result",
  );
}
