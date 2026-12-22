import type { KernelServer } from "@intloom/kernel/diagnostics";
import type trip from "@intloom-example/trip-planner";
import { tripInput } from "@intloom-example/trip-planner";
import type { AgentToolCall } from "@intloom/kernel";
import type { ExecOutput } from "@intloom/loom-sdk/framework";
import { outcome } from "@intloom/loom-sdk";

const needsInfo: ExecOutput<typeof trip.component> = outcome({
  summary: "Where are you going?",
  data: {
    status: "needs_info",
    question: "Where are you going?",
  } as const,
});
// @ts-expect-error The structured result has no text fallback.
const text: ExecOutput<typeof trip.component> = "Ready";
void [needsInfo, text];

export async function plan(
  runtime: KernelServer,
): Promise<readonly AgentToolCall[] | undefined> {
  const { loom } = await runtime.resolveLoom({
    name: "@intloom-example/trip-planner",
  });
  const { runId } = await runtime.startRun({
    loom,
    input: tripInput.parse({ prompt: "A day in Suzhou." }),
  });
  await runtime.waitRun(runId);
  return (await runtime.listExecutions({ runId })).entries[0]?.toolCalls;
}
