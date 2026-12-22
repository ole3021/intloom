import { workflow, outcome, entry } from "@intloom/loom-sdk";
import type { z } from "@intloom/loom-sdk/zod";
import { analyst, writer, reviewer } from "./agents/minutes.ts";
import { prepare } from "./codes/prepare.ts";
import { save } from "./codes/save-minutes.ts";
import { inputSchema } from "./schemas/input.ts";

export type MeetingInput = z.input<typeof inputSchema>;

function data<T>(result: { readonly data?: T } | undefined): T {
  if (result?.data === undefined)
    throw new Error("Required meeting material is missing");
  return result.data;
}

const minutes = workflow(inputSchema)
  .step("prepare", {
    exec: prepare,
    output: {
      transform: (material) =>
        material
          ? { data: material }
          : {
              error: outcome({
                summary: "The selected file contains no meeting text.",
                data: { delivered: false, reason: "empty_input" },
              }),
              next: "[END_WORKFLOW]",
            },
    },
  })
  .step("analyze", {
    exec: analyst,
    input: {
      transform: ({ data: material }) =>
        JSON.stringify({ source: material.source }),
    },
    output: {
      transform: (result) =>
        result.valid
          ? { data: result }
          : {
              error: outcome({
                summary: result.reason,
                data: { delivered: false, reason: "not_meeting" },
              }),
              next: "[END_WORKFLOW]",
            },
    },
  })
  .step("draft", {
    exec: writer,
    input: {
      transform: ({ data: analysis }, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          type: analysis.type,
        }),
    },
  })
  .step("review", {
    exec: reviewer,
    input: {
      transform: ({ data: draft }, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          draft,
        }),
    },
    output: {
      transform: (verdict) =>
        verdict.passed ? { data: verdict, next: "deliver" } : { data: verdict },
    },
    next: { deliver: "save" },
  })
  .step("revise", {
    exec: writer,
    modelOptions: { reasoningEffort: "medium" },
    input: {
      transform: ({ data: review }, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          type: data(step.steps.analyze).type,
          priorDraft: data(step.steps.draft),
          issues: review.issues,
        }),
    },
  })
  .step("recheck", {
    exec: reviewer,
    modelOptions: { reasoningEffort: "high" },
    input: {
      transform: ({ data: draft }, step) =>
        JSON.stringify({
          source: data(step.steps.prepare).source,
          draft,
        }),
    },
    output: {
      transform: (verdict) =>
        verdict.passed
          ? { data: verdict }
          : {
              error: outcome({
                summary: "The revised minutes did not pass review.",
                data: { delivered: false, reason: "review_failed" },
                items: verdict.issues.map(({ problem, revision }) => ({
                  label: problem,
                  text: revision,
                })),
              }),
              next: "[END_WORKFLOW]",
            },
    },
  })
  .step("save", {
    exec: save,
    input: {
      transform: (_, step) => ({
        date: data(step.steps.prepare).date,
        draft: data(step.steps.revise ?? step.steps.draft),
      }),
    },
  })
  .build();

export default entry({
  exec: minutes,
  inputDescription: {
    fields: { prompt: { control: "multiline" }, files: { control: "file" } },
  },
});
