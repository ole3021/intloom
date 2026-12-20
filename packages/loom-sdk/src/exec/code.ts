import { z } from "zod";
import type { LoomInput } from "../loom/input.ts";
import type { CodeContext } from "./context.ts";
import type { OnlyKeys } from "./types.ts";

export type CodeFn<Input = LoomInput, Output = void> = (
  this: void,
  input: Input,
  context: CodeContext,
) => Output | Promise<Output>;

export interface CodeDefinition<Input = LoomInput, Output = void> {
  readonly kind: "code";
  readonly fn: CodeFn<Input, Output>;
  readonly name?: string;
  readonly description?: string;
  readonly inputSchema?: z.ZodType;
  readonly outputSchema?: z.ZodType;
}

export const codeDefinitionSchema = z.strictObject({
  kind: z.literal("code"),
  fn: z.custom<CodeFn<never, unknown>>(
    (value) => typeof value === "function",
    "Expected a Code function",
  ),
  name: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.instanceof(z.ZodType).optional(),
  outputSchema: z.instanceof(z.ZodType).optional(),
});

export function code<
  const Definition extends object,
  In extends z.ZodType | undefined = undefined,
  Out extends z.ZodType | undefined = undefined,
  Input = LoomInput,
>(
  options: Definition &
    OnlyKeys<Definition, Exclude<keyof CodeDefinition, "kind">> & {
      readonly modelOptions?: never;
      readonly name?: string;
      readonly description?: string;
      readonly inputSchema?: In;
      readonly outputSchema?: Out;
      readonly fn: CodeFn<
        In extends z.ZodType ? z.output<In> : Input,
        Out extends z.ZodType ? z.input<Out> : unknown
      >;
    },
): Definition & { readonly kind: "code" } {
  return { ...options, kind: "code" };
}
