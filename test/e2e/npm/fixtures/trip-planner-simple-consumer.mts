import type trip from "@intloom-example/trip-planner-simple";
import { inputSchema } from "@intloom-example/trip-planner-simple";
import type { KernelRuntime, NpmLoomBinding } from "@intloom/kernel";
import type { ExecOutput } from "@intloom/loom-sdk";

const text: ExecOutput<typeof trip> =
  "Morning: a garden. Afternoon: a gallery.";
// @ts-expect-error This Agent has no structured result schema.
const structured: ExecOutput<typeof trip> = { morning: "A garden" };
void [text, structured];

export async function plan(runtime: KernelRuntime) {
  const { loom }: { loom: NpmLoomBinding } = await runtime.loadLoom({
    name: "@intloom-example/trip-planner-simple",
  });
  const input = inputSchema.parse({ prompt: "Two ideas for Suzhou." });
  return runtime.startRun({ loom, input });
}
