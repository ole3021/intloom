import { z } from "zod";

export const storageSaveSchema = z.strictObject({
  filename: z
    .string()
    .min(1)
    .refine(
      (name) => name !== "." && name !== ".." && !/[\\/\0<>:"|?*]/.test(name),
      "Expected a single filename without directory separators",
    ),
  content: z.string(),
  description: z.string().optional(),
});

export interface StorageTools {
  save(
    input: Readonly<z.input<typeof storageSaveSchema>>,
  ): Promise<"saved" | "exists">;
}
