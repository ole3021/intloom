import type { KernelServer } from "@intloom/kernel/diagnostics";
import meeting, { type MeetingInput } from "@intloom/meeting-notes";
import type { RunFile } from "@intloom/kernel";
import {
  agent,
  code,
  workflow,
  type CodeContext,
  type SuggestedEffort,
  type WorkflowInput,
  type WorkflowOutput,
} from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import type { CheckedEntry } from "@intloom/loom-sdk/framework";

const entry: CheckedEntry<typeof meeting> = meeting;
// @ts-expect-error The emitted schema requires exactly one file in this branch.
const noFiles: MeetingInput = { files: [] };
void [entry, noFiles];

const length = code({ fn: (input: string) => input.length });
const standard: SuggestedEffort = "medium";
const reviewer = agent({
  instructions: "Check the source.",
  modelPurpose: "reasoning",
  modelOptions: { reasoningEffort: standard },
});
const review = workflow({ inputSchema: z.string(), outputSchema: z.string() })
  .step("recheck", reviewer, {
    modelOptions: { reasoningEffort: "high" },
  })
  .build();
const modelOptions = { reasoningEffort: "medium" } as const;
const measure = workflow({ inputSchema: z.string(), outputSchema: z.number() });
// @ts-expect-error Code Steps cannot specify a reasoning effort.
measure.step("measure", length, { modelOptions });
measure
  .step("review", review)
  .step("measure", length, {
    output: {
      transform: async (value) => `Length: ${value}`,
    },
  })
  .step("report", length, {
    input: {
      transform: (_, { steps }) => {
        // @ts-expect-error A future step has no result in this view.
        void steps.report;
        // @ts-expect-error A branch may skip the measure Step.
        void steps.measure.length;
        // @ts-expect-error The committed data is text, not the raw numeric result.
        steps.measure?.toFixed();
        return steps.measure?.toUpperCase() ?? "";
      },
    },
  })
  .build();

const original: WorkflowInput<typeof meeting.component> = { prompt: "Source" };
declare const result: WorkflowOutput<typeof meeting.component>;
if (result.data.delivered) {
  const reason: "delivered" = result.data.reason;
  void reason;
}
void original;

export function save(
  context: Extract<CodeContext, { mode: "run" }>,
): Promise<void> {
  return context.fs.write({
    deliver: true,
    path: "minutes.md",
    content: context.startedAt,
  });
}

export async function consume(
  runtime: KernelServer,
  source: string,
): Promise<readonly RunFile[]> {
  const { loom } = await runtime.resolveLoom({ directory: "./build" });
  const { runId } = await runtime.startRun({
    loom,
    input: { files: [source] },
    inputResources: { files: [source] },
  });
  return (await runtime.waitRun(runId)).files;
}
