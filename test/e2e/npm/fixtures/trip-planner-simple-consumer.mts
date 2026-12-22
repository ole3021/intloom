import type { KernelServer } from "@intloom/kernel/diagnostics";
import trip from "@intloom-example/trip-planner-simple";
import type { NamedLoomBinding } from "@intloom/kernel";
import type { ExecOutput } from "@intloom/loom-sdk/framework";

const text: ExecOutput<typeof trip.component> =
  "Morning: a garden. Afternoon: a gallery.";
// @ts-expect-error This Agent has no structured result schema.
const structured: ExecOutput<typeof trip.component> = { morning: "A garden" };
void [text, structured];

export async function plan(runtime: KernelServer) {
  const { loom }: { loom: NamedLoomBinding } = await runtime.resolveLoom({
    name: "@intloom-example/trip-planner-simple",
  });
  const input = trip.inputSchema.parse({ prompt: "Two ideas for Suzhou." });
  return runtime.startRun({ loom, input });
}
