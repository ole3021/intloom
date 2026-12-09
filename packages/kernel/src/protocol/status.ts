import { z } from "zod";

export const endedRunStatusSchema = z.strictObject({
  kind: z.literal("ended"),
  reason: z.enum(["completed", "failed", "cancelled"]),
});
export type EndedRunStatus = Readonly<z.infer<typeof endedRunStatusSchema>>;
export const runStatusSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("open") }),
  endedRunStatusSchema,
]);
export type RunStatus = Readonly<z.infer<typeof runStatusSchema>>;
