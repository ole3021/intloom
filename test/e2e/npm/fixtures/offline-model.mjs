import assert from "node:assert/strict";

export const modelOverrides = { default: { id: "openai/gpt-4o" } };
let sequence = 0;

// Exercise the installed provider's actual serialization and tool rounds.
export async function modelResponse(request, respond) {
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(
    request.headers.get("authorization"),
    "Bearer offline-cli-fixture",
  );
  const body = await request.json();
  assert.equal(body.model, "gpt-4o");
  const { value, tool } = await respond(body);
  const id = ++sequence;
  const output = tool
    ? {
        type: "function_call",
        id: `fc_${id}`,
        call_id: `call_${id}`,
        name: tool.name,
        arguments: JSON.stringify(tool.args),
        status: "completed",
      }
    : {
        type: "message",
        role: "assistant",
        id: `msg_${id}`,
        content: [
          {
            type: "output_text",
            text: typeof value === "string" ? value : JSON.stringify(value),
            annotations: [],
          },
        ],
      };
  return Response.json({
    id: `resp_${id}`,
    model: body.model,
    status: "completed",
    output: [output],
    usage: { input_tokens: 10, output_tokens: 5 },
  });
}
