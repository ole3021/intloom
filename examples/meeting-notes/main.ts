import {
  entry,
  outcome,
  outcomeSchema,
  workflow,
  type WorkflowInput,
} from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import { analyst, writer, reviewer } from "./agents/minutes.ts";
import { prepare } from "./codes/prepare.ts";
import { save } from "./codes/save-minutes.ts";
import { inputSchema } from "./schemas/input.ts";

const outputSchema = outcomeSchema(
  z.union([
    z.strictObject({
      delivered: z.literal(true),
      reason: z.literal("delivered"),
    }),
    z.strictObject({
      delivered: z.literal(false),
      reason: z.enum(["empty_input", "not_meeting", "review_failed"]),
    }),
  ]),
);

function required<T>(value: T | undefined): T {
  if (value === undefined)
    throw new Error("Required meeting material is missing");
  return value;
}

const minutes = workflow({ inputSchema, outputSchema })
  .step("prepare", prepare, {
    route: { by: "kind", cases: { ready: "analyze", empty: "explain" } },
  })
  .step("analyze", analyst, {
    input: ({ source }) => JSON.stringify({ source }),
    route: { by: "valid", cases: { true: "draft", false: "explain" } },
  })
  .step("draft", writer, {
    input: ({ type }, { steps }) =>
      JSON.stringify({ source: required(steps.prepare?.source), type }),
  })
  .step("review", reviewer, {
    input: (draft, { steps }) =>
      JSON.stringify({ source: required(steps.prepare?.source), draft }),
    route: { by: "passed", cases: { true: "save", false: "revise" } },
  })
  .step("revise", writer, {
    modelOptions: { reasoningEffort: "medium" },
    input: ({ issues }, { steps }) =>
      JSON.stringify({
        source: required(steps.prepare?.source),
        type: required(steps.analyze).type,
        priorDraft: required(steps.draft),
        issues,
      }),
  })
  .step("recheck", reviewer, {
    modelOptions: { reasoningEffort: "high" },
    input: (draft, { steps }) =>
      JSON.stringify({ source: required(steps.prepare?.source), draft }),
    route: { by: "passed", cases: { true: "save", false: "explain" } },
  })
  .step("save", save, {
    input: (_, { steps }) => ({
      date: required(steps.prepare?.date),
      draft: required(steps.revise ?? steps.draft),
    }),
    route: "[END_WORKFLOW]",
  })
  .map("explain", (decision) => {
    if ("kind" in decision)
      return outcome({
        summary: "The selected file contains no meeting text.",
        data: { delivered: false, reason: "empty_input" } as const,
      });
    if ("valid" in decision)
      return outcome({
        summary: decision.reason,
        data: { delivered: false, reason: "not_meeting" } as const,
      });
    return outcome({
      summary: "The revised minutes did not pass review.",
      data: { delivered: false, reason: "review_failed" } as const,
      items: decision.issues.map(({ problem, revision }) => ({
        label: problem,
        text: revision,
      })),
    });
  })
  .build();

export type MeetingInput = WorkflowInput<typeof minutes>;

export default entry({
  exec: minutes,
  inputDescription: {
    fields: { prompt: { control: "multiline" }, files: { control: "file" } },
  },
});
