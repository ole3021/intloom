import { z } from "zod";
import { type CodeDefinition, codeDefinitionSchema } from "../exec/code.ts";
import type { ExecOutput } from "../exec/types.ts";
import type { JsonData, JsonResult } from "../json.ts";
import { fileInputs } from "./fs.ts";
import { processInputSchema } from "./process.ts";
import { askInputSchema } from "./user.ts";

export const builtinTools = {
  "fs.read": {
    description: "Read a UTF-8 file at a complete path.",
    input: fileInputs.read,
  },
  "fs.write": {
    description: "Write a UTF-8 file at a complete path.",
    input: fileInputs.write,
  },
  "fs.mkdir": {
    description: "Create a directory and its parents at a complete path.",
    input: fileInputs.mkdir,
  },
  "fs.stat": {
    description: "Inspect a path; missing paths return null.",
    input: fileInputs.stat,
  },
  "fs.list": {
    description: "List one directory level.",
    input: fileInputs.list,
  },
  "fs.remove": {
    description: "Remove a file or directory.",
    input: fileInputs.remove,
  },
  "fs.mkdtemp": {
    description: "Create a registered temporary directory.",
    input: fileInputs.mkdtemp,
  },
  "process.run": {
    description: "Run a command directly and return its execution receipt.",
    input: processInputSchema,
  },
  "user.ask": {
    description: "Ask the user a question and wait for their answer.",
    input: askInputSchema,
  },
} as const;

export type BuiltinTool = keyof typeof builtinTools;
export const toolNameSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]*$/);
export type ToolDefinition = CodeDefinition<never, unknown> & {
  readonly name: string;
  readonly description: string;
};

export const toolDefinitionSchema = codeDefinitionSchema.extend({
  name: toolNameSchema,
  description: z.string().trim().min(1),
});

type ToolInput<T> = T extends {
  readonly inputSchema: infer S extends z.ZodType;
}
  ? z.output<S>
  : Record<string, never>;

type CheckedTool<T> = [ToolInput<T>] extends [JsonData<ToolInput<T>>]
  ? T extends CodeDefinition<ToolInput<T>, unknown>
    ? [ExecOutput<T>] extends [JsonResult<ExecOutput<T>>]
      ? T extends { readonly outputSchema: infer S extends z.ZodType }
        ? [ExecOutput<T>] extends [z.input<S>]
          ? [z.output<S>] extends [JsonResult<z.output<S>>]
            ? T
            : never
          : never
        : T
      : never
    : never
  : never;

export type CheckedTools<T extends readonly ToolDefinition[]> = {
  [K in keyof T]: CheckedTool<T[K]>;
};
