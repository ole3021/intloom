import type { CodeDefinition } from "@intloom/loom-sdk/framework";
import { z } from "zod";
export function codeInputParameters(tool: CodeDefinition<never, unknown>) {
  return tool.inputSchema
    ? z.toJSONSchema(tool.inputSchema, {
        io: "input",
        target: "draft-7",
      })
    : { type: "object", properties: {}, additionalProperties: false };
}
