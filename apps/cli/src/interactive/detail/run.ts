import { setTimeout as delay } from "node:timers/promises";
import { useEffect, useState } from "react";
import type { AgentFacts, HistorySummary, RunState } from "@intloom/kernel";
import { formatStepPath } from "@intloom/loom-sdk/framework";
import { describeError } from "../../i18n/common.ts";
import type { RunView, WorkspaceApi } from "../../operations/workspace.ts";
import { t } from "../ui/messages.ts";
import { forecast, effortNote } from "../setup/effort.tsx";
import { loadTarget, type Navigation } from "../navigation.ts";

export function useRun(api: WorkspaceApi, runId: string) {
  const [view, setView] = useState<RunView>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh restarts observation after mutations to the same Run.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function follow() {
      while (!signal.aborted) {
        let failed = false;
        for await (const update of api.watch(runId, signal)) {
          if (signal.aborted) return;
          setView(update);
          setError("");
          failed =
            update.state.status.kind === "ended" &&
            update.state.status.reason === "failed";
        }
        if (!failed) return;
        await delay(3500, undefined, { signal });
      }
    }
    void follow().catch((cause) => {
      if (!signal.aborted) setError(describeError(cause));
    });
    return () => controller.abort();
  }, [api, runId, revision]);
  return { view, error, refresh: () => setRevision((x) => x + 1) };
}
export async function rerun(
  nav: Navigation,
  state: RunState,
  created: HistorySummary,
) {
  const response = await nav.api.historyDetail({
    runId: state.runId,
    historyId: created.historyId,
  });
  if (
    response.status !== "found" ||
    !("entry" in response) ||
    response.entry.type !== "created"
  )
    throw new Error(t.notFound);
  const loaded = await loadTarget(nav.api, {
    loom: state.loom,
    entryId: state.entryId,
  });
  nav.setup(loaded, response.entry.data);
}
export function eventName({ type }: HistorySummary) {
  if (type === "created") return t.eventCreated;
  if (type === "question") return t.eventQuestion;
  if (type === "answer") return t.eventAnswer;
  if (type === "resume-abandoned") return t.resumeAbandoned;
  return t[type];
}
export function receiptLines(
  { effort, model, modelRef, usage }: AgentFacts,
  view: "list" | "detail",
) {
  const detail = view === "detail";
  const requested =
    effort?.requested ??
    effort?.effective.value ??
    modelRef?.options?.reasoningEffort ??
    undefined;
  const level =
    detail && effort
      ? forecast(effort, requested)
      : (requested ?? t.serviceDefault);
  return [
    detail ? [model, effort?.step].filter(Boolean).join(" · ") : effort?.step,
    (effort || modelRef) && `${t.requestedEffort} ${level}`,
    (detail || effort?.reported !== undefined) &&
      `${t.reportedEffort} ${effort?.reported ?? t.notReported}`,
    (detail || usage?.reasoningTokens !== undefined) &&
      `${t.tokens.reasoningTokens} ${usage?.reasoningTokens ?? t.notReported}`,
    !detail && model,
    effort && effortNote(effort),
  ].filter(Boolean);
}
export function fact(item: HistorySummary) {
  const parts = eventFields(item);
  if (item.type !== "step" && item.stepPath)
    return [formatStepPath(item.stepPath), ...parts];
  return parts;
}
function eventFields(item: HistorySummary) {
  switch (item.type) {
    case "step":
      return [item.name, t[item.action], "next" in item ? item.next : ""];
    case "phase":
      return [
        t[item.phase],
        item.pause?.type === "upgrade"
          ? `${t.upgradePause}  ${item.pause.upgradeId}`
          : item.pause
            ? t.userPause
            : "",
        item.continuation?.target,
      ];
    case "interrupted":
      return [t[item.phase]];
    case "unavailable":
      return [t.unsupportedRecord];
    case "resume-abandoned":
      return [t.resumeAbandoned, item.step];
    case "finished":
      return [item.status, item.errorType];
    case "created":
      return [item.entryKind, item.entryId];
    case "question":
      return [t[item.status], item.questionId];
    case "answer":
      return [t[item.submission], t[item.status], item.questionId];
    case "storage":
      return [item.change === "created" ? t.written : t.overwritten, item.path];
    case "tool-call":
      return [item.status, item.name];
    case "agent-receipt":
      return receiptLines(item, "list");
    case "execution":
      return [
        item.action === "created" ? t.eventCreated : t.completed,
        item.executionId,
      ];
    case "boundary":
      return [item.boundary, item.status, item.errorType];
    case "shared-work-dir":
      return [item.path];
    case "process":
      return [item.process.kind, item.process.pid];
    case "model-warning":
      return [];
  }
}
