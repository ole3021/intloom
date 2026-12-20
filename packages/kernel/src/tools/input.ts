import type { z } from "zod";
import { LoomError } from "../errors.ts";

export function parseToolInput<S extends z.ZodType>(
  tool: string,
  schema: S,
  input: unknown,
): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new LoomError("validation", `Invalid ${tool} input`, {
      details: {
        tool,
        issues: parsed.error.issues.map(({ code, path, message }) => ({
          code,
          path: path.map((part) =>
            typeof part === "symbol" ? String(part) : part,
          ),
          message,
        })),
      },
    });
  return parsed.data;
}
