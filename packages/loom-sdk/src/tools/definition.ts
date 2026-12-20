import { z } from "zod";
import { type CodeDefinition, codeDefinitionSchema } from "../exec/code.ts";
import type { ExecOutput, KnownSchemas } from "../exec/types.ts";
import type { JsonData, JsonResult } from "../json.ts";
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
  ? T extends CodeDefinition<ToolInput<T>, unknown> &
      KnownSchemas<T, "inputSchema" | "outputSchema">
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
