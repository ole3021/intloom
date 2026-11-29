import meeting, { type inputSchema } from "@intloom-example/meeting-notes";
import type { KernelRuntime, RunFile } from "@intloom/kernel";
import type {
  CheckedEntry,
  LoomSchemaOutput,
  RunContext,
} from "@intloom/loom-sdk";

type Input = LoomSchemaOutput<typeof inputSchema>;
const entry: CheckedEntry<typeof meeting, Input> = meeting;
// @ts-expect-error The emitted schema requires exactly one file in this branch.
const noFiles: Input = { files: [] };
void [entry, noFiles];

export function save(context: RunContext): Promise<"saved" | "exists"> {
  return context.storage.save({
    filename: "minutes.md",
    content: context.startedAt,
  });
}

export async function consume(
  runtime: KernelRuntime,
  source: string,
): Promise<readonly RunFile[]> {
  const { loom } = await runtime.loadLocalLoom({ directory: "./build" });
  const { runId } = await runtime.startRun({
    loom,
    input: { files: [source] },
    inputResources: { files: [source] },
  });
  return (await runtime.waitRun(runId)).files;
}
