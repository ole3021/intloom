import type { RunState } from "@intloom/kernel";

export function runAttention(state: RunState) {
  if (state.status.kind === "ended") return;
  if (state.phase === "paused") return "paused";
  if (state.interruption) return "interrupted";
  if (state.phase !== "running") return;
  if (state.questions.length) return "question";
  // A saved answer can leave the Workflow waiting for explicit continuation.
  if (state.workflow?.waitingFor) return "interrupted";
}
