import {
  compiledToolSchema,
  type CompiledTool,
  type ToolDefinition,
} from "@intloom/loom-sdk/framework";
import { codeInputParameters } from "./code.ts";
import type { CompilerIssue } from "../contracts.ts";
export function agentTools(
  definitions: readonly ToolDefinition[],
  file: string,
  path: readonly string[],
  diagnostics: CompilerIssue[],
) {
  const tools: CompiledTool[] = [];
  for (const tool of definitions) {
    try {
      tools.push(
        compiledToolSchema.parse({
          name: tool.name,
          parameters: codeInputParameters(tool),
        }),
      );
    } catch {
      diagnostics.push({
        code: "INVALID_TOOL_INPUT",
        file,
        path: [...path, "tools", tool.name, "inputSchema"],
        message: "Tool input must project to a JSON Schema object",
      });
    }
  }
  return tools;
}
