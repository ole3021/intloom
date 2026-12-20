import { EventSourceParserStream } from "eventsource-parser/stream";
import { LoomError } from "../../errors.ts";
import type { ProviderConnection } from "../contracts.ts";

export const toolNamespace = "loom";

export function billingHeaders({
  organizationId,
  projectId,
}: ProviderConnection) {
  const headers: Record<string, string> = {};
  if (organizationId) headers["OpenAI-Organization"] = organizationId;
  if (projectId) headers["OpenAI-Project"] = projectId;
  return headers;
}

export function subscriptionOptions(tools?: unknown[]) {
  return {
    stream: true,
    ...(tools?.length && {
      tools: [
        {
          type: "namespace",
          name: toolNamespace,
          description: "Tools provided by this Loom",
          tools,
        },
      ],
    }),
  };
}

export async function completed(response: Response) {
  if (!response.body)
    throw new LoomError("execution", "Empty Provider response");
  const events = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream());
  for await (const event of events) {
    if (event.data === "[DONE]") break;
    const data = JSON.parse(event.data);
    if (data.type === "response.completed") return data.response;
    if (["response.failed", "response.incomplete", "error"].includes(data.type))
      throw new LoomError(
        "execution",
        "Provider did not complete the streamed response",
      );
  }
  throw new LoomError(
    "execution",
    "Provider stream ended before response.completed",
  );
}
