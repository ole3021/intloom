import { z } from "zod";

export const absolutePathSchema = z.string().regex(
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Paths cannot contain NUL.
  /^(?![\s\S]*\x00)(?:\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/,
  "Expected a complete execution-environment path",
);

export const loomInputSchema = z
  .strictObject({
    prompt: z.string().optional(),
    files: z.array(absolutePathSchema).readonly().optional(),
    folders: z.array(absolutePathSchema).readonly().optional(),
  })
  .readonly();

// A packaged Loom and its host can load separate copies of the SDK.
const standardInput = Symbol.for("@intloom/loom-sdk/loomInputSchema");
Object.defineProperty(loomInputSchema, standardInput, { value: true });
export function isLoomInputSchema(schema: z.ZodType) {
  return Object.hasOwn(schema, standardInput);
}

export type LoomInput = z.infer<typeof loomInputSchema>;
export type LoomSchema = z.ZodType;
export type LoomSchemaOutput<S extends LoomSchema> = z.output<S>;
