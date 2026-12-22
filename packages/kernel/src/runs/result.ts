import { z } from "zod";
import { executionConclusionSchema } from "../executions/contracts.ts";
import { runResultFields } from "../protocol/outcome.ts";

export type { ArtifactRef, OutputIssue, RunFile } from "../protocol/outcome.ts";
export const runResultSchema = z.strictObject({
  ...runResultFields,
  execution: executionConclusionSchema,
});
export type RunResult = z.infer<typeof runResultSchema>;

export type RunResultRead =
  | { readonly status: "not-found" }
  | { readonly status: "not-ready" }
  | { readonly status: "ready"; readonly result: RunResult };
