import type { AgentFacts } from "./contracts.ts";

export function addReceipt(
  previous: AgentFacts | undefined,
  current: AgentFacts,
): AgentFacts {
  if (!previous) return current;
  const usage = { ...previous.usage };
  for (const key of [
    "inputTokens",
    "outputTokens",
    "reasoningTokens",
    "totalTokens",
  ] as const) {
    const count = current.usage?.[key];
    if (count !== undefined) usage[key] = (usage[key] ?? 0) + count;
  }
  const a = previous.metrics;
  const b = current.metrics;
  return {
    ...current,
    ...(Object.keys(usage).length && { usage }),
    ...(a &&
      b && {
        metrics: {
          generations: a.generations + b.generations,
          corrections: a.corrections + b.corrections,
          requests: a.requests + b.requests,
          modelMs: a.modelMs + b.modelMs,
          incomplete: a.incomplete || b.incomplete,
        },
      }),
  };
}
