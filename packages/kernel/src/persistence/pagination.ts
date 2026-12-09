import { createHash } from "node:crypto";
import { z } from "zod";
import { LoomError } from "../errors.ts";

export interface PageOptions {
  readonly limit?: number;
  readonly cursor?: string;
}

export interface Page<T> {
  readonly entries: readonly T[];
  readonly nextCursor?: string;
}

export const pageOptionsSchema = z.strictObject({
  limit: z.number().int().min(1).max(1000).default(100),
  cursor: z.string().min(1).optional(),
});

const cursorSchema = z.strictObject({
  version: z.literal(1),
  scope: z.string(),
  position: z.union([z.string(), z.number().int().nonnegative()]),
});

export function cursorScope(parts: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function cursorPosition(
  cursor: string | undefined,
  scope: string,
): string | number | undefined {
  if (cursor === undefined) return;
  let parsed: z.infer<typeof cursorSchema>;
  try {
    const bytes = Buffer.from(cursor, "base64url");
    if (bytes.toString("base64url") !== cursor)
      throw new Error("Invalid base64url encoding");
    parsed = cursorSchema.parse(JSON.parse(bytes.toString("utf8")));
  } catch (cause) {
    throw new LoomError("validation", "Invalid cursor", { cause });
  }
  if (parsed.scope !== scope)
    throw new LoomError("validation", "Cursor does not belong to this query");
  return parsed.position;
}

export function encodeCursor(scope: string, position: string | number) {
  return Buffer.from(JSON.stringify({ version: 1, scope, position })).toString(
    "base64url",
  );
}

export function page<T>(
  rows: readonly T[],
  limit: number,
  scope: string,
  position: (row: T) => string | number,
): Page<T> {
  const entries = rows.slice(0, limit);
  const last = entries.at(-1);
  return {
    entries,
    ...(rows.length > limit && last !== undefined
      ? {
          nextCursor: encodeCursor(scope, position(last)),
        }
      : {}),
  };
}
