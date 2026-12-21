import type { KernelServer } from "@intloom/kernel/diagnostics";
import meeting, { type MeetingInput } from "@intloom/meeting-notes";
import type { RunFile } from "@intloom/kernel";
import {
  agent,
  code,
  workflow,
  type CodeContext,
  type SuggestedEffort,
} from "@intloom/loom-sdk";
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
workflow()
  .step("recheck", {
    exec: reviewer,
    modelOptions: { reasoningEffort: "high" },
  })
  .build();
const modelOptions = { reasoningEffort: "medium" } as const;
// @ts-expect-error Code Steps cannot specify a reasoning effort.
workflow().step("measure", { exec: length, modelOptions });
workflow()
  .step("measure", {
    exec: length,
    output: {
      transform: async (value) => ({ data: `Length: ${value}` }),
    },
  })
  .step("report", {
    exec: length,
    input: {
      transform: (_, { steps }) => {
        // @ts-expect-error A future step has no result in this view.
        void steps.report;
        // @ts-expect-error A branch may skip the measure Step.
        void steps.measure.data;
        // @ts-expect-error The committed data is text, not the raw numeric result.
        steps.measure?.data.toFixed();
        return steps.measure?.data.toUpperCase() ?? "";
      },
    },
  })
  .build();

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
  const { loom } = await runtime.loadLoom({ directory: "./build" });
  const { runId } = await runtime.startRun({
    loom,
    input: { files: [source] },
    inputResources: { files: [source] },
  });
  return (await runtime.waitRun(runId)).files;
}
