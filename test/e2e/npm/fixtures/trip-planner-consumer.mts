import type trip from "@intloom-example/trip-planner";
import { tripInput } from "@intloom-example/trip-planner";
import type { AgentToolCall, KernelRuntime } from "@intloom/kernel";
import type { ExecOutput } from "@intloom/loom-sdk";

const needsInfo: ExecOutput<typeof trip> = {
  status: "needs_info",
  question: "Where are you going?",
};
// @ts-expect-error The structured result has no text fallback.
const text: ExecOutput<typeof trip> = "Ready";
void [needsInfo, text];

export async function plan(
  runtime: KernelRuntime,
): Promise<readonly AgentToolCall[] | undefined> {
  const { loom } = await runtime.loadLoom({
    name: "@intloom-example/trip-planner",
  });
  const { runId } = await runtime.startRun({
    loom,
    input: tripInput.parse({ prompt: "A day in Suzhou." }),
  });
  await runtime.waitRun(runId);
  return (await runtime.listExecutions({ runId })).entries[0]?.toolCalls;
}
