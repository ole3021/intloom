import type { RunState } from "@intloom/kernel";
import { messages as m } from "../command/messages.ts";

export function stepText(workflow: RunState["workflow"], showNext = false) {
  const path = workflow?.current ?? (showNext ? workflow?.next : undefined);
  const label = workflow?.label;
  return label && path?.includes(".") ? `${label} (${path})` : (label ?? path);
}

export function loopText({ workflow }: Pick<RunState, "workflow">) {
  const loop = workflow?.loop;
  if (!loop) return;
  const text =
    loop.max !== undefined
      ? m.repeatProgress(
          loop.finished ? undefined : loop.index + 1,
          loop.completed,
          loop.max,
        )
      : m.loopProgress(
          loop.finished ? undefined : loop.index + 1,
          loop.completed,
          loop.total ?? 0,
        );
  return `${loop.label ?? loop.name}  ${text}`;
}

export function progressText(state: RunState) {
  const { metrics, timing } = state;
  const lines: string[] = [];
  const loop = loopText(state);
  if (loop) lines.push(loop);
  if (metrics && state.agentExecutionCount)
    lines.push(
      `${m.modelStats}  ${[state.agentExecutionCount, metrics.generations, metrics.corrections, metrics.requests, metrics.toolCalls].join(" / ")}${metrics.incomplete ? `  ${m.incompleteUsage}` : ""}`,
    );
  if (timing)
    lines.push(
      `${m.durations}  ${[state.elapsedMs, timing.executionMs, timing.waitingMs, timing.pausedMs, metrics?.modelMs ?? 0].join(" / ")}`,
    );
  return lines;
}
