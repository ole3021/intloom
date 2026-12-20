import { absolutePathSchema } from "@intloom/loom-sdk/framework";
import { z } from "@intloom/loom-sdk/zod";

export const inputSchema = z.union([
  z.strictObject({
    prompt: z.string().trim().min(1).describe("Original meeting text"),
  }),
  z.strictObject({
    files: z
      .tuple([absolutePathSchema])
      .describe("One UTF-8 meeting source file"),
  }),
]);
