import { z } from "zod";

export const absolutePathSchema = z
  .string()
  .refine(
    (value) =>
      !value.includes("\0") &&
      (value.startsWith("/") ||
        /^[A-Za-z]:[\\/]/.test(value) ||
        /^\\\\[^\\]+\\[^\\]+/.test(value)),
    "Expected a complete execution-environment path",
  );

export const loomInputSchema = z
  .strictObject({
    prompt: z.string().optional(),
    files: z.array(absolutePathSchema).readonly().optional(),
    folders: z.array(absolutePathSchema).readonly().optional(),
  })
  .readonly();

export type LoomInput = z.infer<typeof loomInputSchema>;
export type LoomSchema = z.ZodType;
export type LoomSchemaOutput<S extends LoomSchema> = z.output<S>;
