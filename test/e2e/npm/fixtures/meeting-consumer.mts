import meeting, { type inputSchema } from "@intloom-example/meeting-notes";
import type { KernelServer, RunFile } from "@intloom/kernel";
import { code, workflow, type CodeContext } from "@intloom/loom-sdk";
import type {
  CheckedEntry,
  LoomSchemaOutput,
} from "@intloom/loom-sdk/framework";

type Input = LoomSchemaOutput<typeof inputSchema>;
const entry: CheckedEntry<typeof meeting, Input> = meeting;
// @ts-expect-error The emitted schema requires exactly one file in this branch.
const noFiles: Input = { files: [] };
void [entry, noFiles];

const length = code({ fn: (input: string) => input.length });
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
  return context.fs.save({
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
