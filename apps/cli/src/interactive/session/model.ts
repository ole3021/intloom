import { basename } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { RunOutcome, RunState } from "@intloom/kernel";
import type { Row } from "../../operations/workspace.ts";
import { t } from "../ui/messages.ts";

export function plain(value: string) {
  return stripVTControlCharacters(value).replaceAll(/\p{Cc}/gu, " ");
}
export function valueText(value: RunOutcome["value"], full = false) {
  if (value === undefined) return t.noValue;
  if (typeof value === "string" && value.trim()) return value;
  return JSON.stringify(value, null, full ? 2 : undefined);
}
export function project({ loom }: Row | RunState) {
  return "projectDir" in loom ? loom.projectDir : undefined;
}
export function title(row: Row | RunState) {
  const dir = project(row);
  const entry = row.entryName ?? row.entryId;
  return plain(
    [
      dir ? basename(dir) : (row.displayName ?? row.loom.name),
      entry,
      !dir && row.runId.slice(0, 8),
    ]
      .filter(Boolean)
      .join(" · "),
  );
}
export function pending(state: Row["state"]) {
  return state?.phase === "running" &&
    state.status.kind === "open" &&
    !state.interruption
    ? state.questions
    : [];
}

export function matchingQuestions(row: Row) {
  const questions = pending(row.state);
  const hits = row.hits;
  if (!hits?.length || hits.some((h) => h.source === "run")) return questions;
  return questions.filter((q) =>
    hits.some((h) => h.source === "question" && h.questionId === q.questionId),
  );
}

export function status(row: Row | RunState) {
  if (row.status.kind === "ended") return t[row.status.reason];
  const state = "questions" in row ? row : row.state;
  if (state?.interruption) return t.interrupted;
  const questions = pending(state);
  if (questions.length) return `${t.pending} ${questions.length}`;
  if (state?.phase === "running" && state.workflow?.waitingFor)
    return t.needsResume;
  return t[row.phase];
}

export const scopes = [
  "all",
  "pending",
  "active",
  "paused",
  "failed",
  "ended",
] as const;
export type Scope = (typeof scopes)[number];
export function inScope(row: Row, scope: Scope) {
  switch (scope) {
    case "pending":
      return matchingQuestions(row).length > 0;
    case "active":
      return (
        row.status.kind === "open" &&
        row.phase !== "paused" &&
        !pending(row.state).length
      );
    case "paused":
      return row.phase === "paused";
    case "failed":
      return row.status.kind === "ended" && row.status.reason === "failed";
    case "ended":
      return row.status.kind === "ended";
    case "all":
      return true;
  }
}
export function slot(index: number, count: number, visible: number) {
  return Math.max(
    0,
    Math.min(count - visible, index - Math.floor(visible / 2)),
  );
}
export function move(key: string, page = 5) {
  switch (key) {
    case "up":
    case "k":
      return -1;
    case "down":
    case "j":
      return 1;
    case "pageup":
      return -page;
    case "pagedown":
      return page;
    case "home":
      return -Infinity;
    case "end":
      return Infinity;
    default:
      return 0;
  }
}
