import { resolve } from "node:path";
import type {
  AgentFacts,
  HistorySummary,
  RunPhase,
  RunSummary,
} from "@intloom/kernel";
import type {
  KernelOperations,
  RunOutcome,
  RunState,
} from "@intloom/kernel/protocol";
import { locale } from "../i18n/resolve.ts";
import { common } from "../i18n/common.ts";
import { effortText } from "./effort.ts";
import { errorText } from "./errors.ts";
import { messages as m } from "./messages.ts";
import { progressText, stepText } from "../operations/progress.ts";
import { type Common, cli } from "./options.ts";
import { action, type Line, type Mark } from "./terminal.ts";

const reasons = {
  completed: m.completed,
  failed: m.failed,
  cancelled: m.cancelled,
};
export const phaseLabels: Record<RunPhase, string> = {
  preparing: m.preparing,
  running: m.running,
  pausing: m.pausing,
  paused: m.paused,
  cancelling: m.cancelling,
  finalizing: m.finalizing,
  finished: m.finished,
};

function label({ status, phase }: Pick<RunState, "status" | "phase">) {
  return status.kind === "ended" ? reasons[status.reason] : phaseLabels[phase];
}

export function runMark({
  status,
  phase,
}: Pick<RunState, "status" | "phase">): Mark {
  if (status.kind === "ended")
    return status.reason === "completed" ? "done" : status.reason;
  return phase === "cancelling" || phase === "paused" || phase === "pausing"
    ? "waiting"
    : "info";
}

export function runListText(entries: readonly RunSummary[]): Line[] {
  const time = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return entries.map((row) => ({
    mark: runMark(row),
    text: `${time.format(new Date(row.createdAt))}  ${label(row)}  ${row.loom.name}@${row.loom.version}  ${row.entryId ? `${row.entryId}  ` : ""}${row.runId}`,
  }));
}

export function stateText(
  state: RunState,
  flags: Common & { questions: boolean },
) {
  const { loom, runId, questions, resultReady, interruption, workflow } = state;
  const interrupted = interruption && !resultReady;
  const header = [
    interrupted ? m.interrupted : label(state),
    `${loom.name}@${loom.version}`,
  ];
  if (state.entryId) header.push(`${m.operation} ${state.entryId}`);
  const step = stepText(workflow, !!state.pause);
  if (!flags.questions && step) header.push(`${m.step} ${step}`);
  if (questions.length && !interrupted)
    header.push(m.pendingQuestions({ count: questions.length }));
  const lines: Line[] = [header.join("  ")];
  if (!flags.questions) {
    lines.push(...progressText(state));
    lines.push(`${loom.source}  ${loom.directory}`);
    if (loom.buildId) lines.push(`${m.buildId}  ${loom.buildId}`);
  }
  if (state.pause)
    lines.push(
      state.pause.type === "upgrade"
        ? `${m.upgradePause}  ${state.pause.upgradeId}`
        : m.userPause,
    );
  if (state.resumeAbandonedAt)
    lines.push(`${m.resumeAbandoned}  ${state.resumeAbandonedAt}`);
  if (!flags.questions && state.agentExecutionCount) {
    const { inputTokens, outputTokens, totalTokens } = state.usage;
    lines.push(
      `${m.knownTokens}  ${[inputTokens, outputTokens, totalTokens].map((tokens) => tokens?.known ?? m.effort.unreported).join(" / ")}`,
    );
  }
  const tokens = state.usage.reasoningTokens;
  if (!flags.questions && tokens)
    lines.push(
      `${m.effort.tokens}  ${tokens.known}  (${m.effort.coverage(tokens.reportedBy, state.agentExecutionCount)})`,
    );
  if (flags.questions && !questions.length) lines.push(m.noQuestions);
  if (interrupted) lines.push(`${interruption.reason}  ${m.cannotAnswer}`);
  else if (state.resumeReason === "pause" || state.resumeReason === "answer") {
    if (state.phase !== "paused") lines.push(m.resumeRequired);
    lines.push(action(m.next, cli(flags, "resume", runId)));
    return lines;
  } else if (resultReady)
    lines.push(action(m.viewResult, cli(flags, "result", runId)));
  else {
    for (const { questionId, question, status, issues, step } of questions) {
      if (flags.questions && step) lines.push(`${m.step}  ${step}`);
      const mode = {
        text: m.text,
        confirm: m.confirm,
        single: m.single,
        multiple: m.multiple,
      }[question.mode];
      const prompt = question.question;
      lines.push(
        `${status === "deferred" ? `${m.deferred}  ` : ""}${mode}  ${!flags.questions && prompt.length > 120 ? `${prompt.slice(0, 120)}…` : prompt}`,
      );
      if (flags.questions) {
        if (question.context) lines.push(question.context);
        if ("options" in question) {
          for (const item of question.options)
            lines.push(`  ${item.label}  ${JSON.stringify(item.value)}`);
        }
        const actions = [
          "options" in question && question.allowCustom && "--custom",
          question.allowSkip && "--skip",
          question.allowDefer && "--defer",
        ].filter(Boolean);
        if (actions.length) lines.push(`${m.available}  ${actions.join("  ")}`);
        for (const issue of issues)
          lines.push(
            `${m.correction}  ${issue.path.join(".")}  ${issue.message}`,
          );
      }
      lines.push(action(m.reply, cli(flags, "answer", questionId)));
    }
  }
  if (
    state.resumeReason === "failure" ||
    state.resumeReason === "interruption"
  ) {
    lines.push(action(m.next, cli(flags, "resume", runId)));
    if (resultReady)
      lines.push(action(m.abandon, cli(flags, "abandon", runId)));
  } else if ((!resultReady && !questions.length) || interrupted)
    lines.push(action(m.later, cli(flags, "state", runId)));
  return lines;
}

function preview(text: string, command: string): Line[] {
  if (text.length <= 640 && text.split("\n").length <= 8) return [text];
  const start = text.split("\n", 8).join("\n").slice(0, 640);
  return [
    `${start}…`,
    action(m.moreChars({ count: text.length - start.length }), command),
  ];
}

export function outcomeText(
  outcome: RunOutcome,
  flags: Common,
  readLoomOutcome: typeof import("@intloom/loom-sdk").readLoomOutcome,
  view: "run" | "wait" | "result" | "value" | "files" | "outputs" = "result",
) {
  const { runId, status, error, value, files, outputs } = outcome;
  const foreground = view === "run" || view === "wait";
  const full = foreground || view === "result";
  const lines: Line[] = [];
  if (!foreground) {
    lines.push(`${reasons[status.reason]}  ${runId}`);
    if (full && outcome.entryId)
      lines.push(`${m.operation}  ${outcome.entryId}  ${outcome.entryKind}`);
    if (full && outcome.buildId) lines.push(`${m.buildId}  ${outcome.buildId}`);
  } else if (error) {
    lines.push(reasons[status.reason]);
  } else if (value === undefined && !files.length) {
    lines.push(m.emptyResult);
  }
  if (outcome.failedStep) lines.push(`${m.failedStep}  ${outcome.failedStep}`);
  if (error) lines.push(errorText(error));
  const visible = view === "files" ? files : files.slice(0, 5);
  if (view === "value")
    lines.push(
      value === undefined
        ? m.noValue
        : typeof value === "string"
          ? value
          : JSON.stringify(value, null, 2),
    );
  else if (full && value !== undefined) {
    const business = readLoomOutcome(value);
    const body = business
      ? [
          business.summary,
          ...(business.items ?? []).map(({ label, text, path }) => {
            const location = path && resolve(outcome.workDir, path);
            const item = `${label}  ${text}`;
            if (
              !location ||
              (foreground && visible.some((file) => file.path === location))
            )
              return item;
            return foreground
              ? `${item}  (${m.hint}  ${location})`
              : `${item}  ${location}`;
          }),
        ].join("\n")
      : typeof value === "string" && (!foreground || value.trim())
        ? value
        : JSON.stringify(value);
    if (foreground && (business || typeof value === "string")) lines.push(body);
    else lines.push(...preview(body, cli(flags, "result", runId, "--value")));
    if (business && !error && !files.length) lines.push(common.noDelivery);
  }
  if (view === "files" || (full && files.length)) {
    if (!foreground) lines.push(m.fileCount({ count: files.length }));
    for (const file of visible)
      lines.push(
        `${foreground ? "" : "  "}${file.change === "created" ? m.written : m.overwritten}  ${file.path}`,
      );
    if (visible.length < files.length)
      lines.push(
        action(
          m.moreFiles({ count: files.length - visible.length }),
          cli(flags, "result", runId, "--files"),
        ),
      );
  }
  if (foreground && outputs.status === "ready") {
    if (!files.length)
      lines.push(action(m.declared, cli(flags, "result", runId, "--outputs")));
  } else if (view === "outputs" || (full && outputs.status !== "none")) {
    const check = {
      none: m.undeclared,
      ready: m.allOutputs,
      incomplete: m.incomplete,
    }[outputs.status];
    lines.push(`${m.declared}  ${check}`);
    if (view === "outputs")
      for (const [name, ref] of Object.entries(outputs.result)) {
        for (const path of ref.type === "files" ? ref.paths : [ref.path])
          lines.push(`  ${name}  ${path}`);
      }
    for (const issue of view === "outputs"
      ? outputs.issues
      : outputs.issues.slice(0, 3))
      lines.push(`  ${issue.name}  ${issue.reason}  ${issue.path}`);
    if (view !== "outputs" && outputs.issues.length > 3)
      lines.push(
        action(
          m.moreIssues({ count: outputs.issues.length - 3 }),
          cli(flags, "result", runId, "--outputs"),
        ),
      );
  }
  if (full && status.reason === "failed") {
    lines.push(action(m.inspect, cli(flags, "history", runId, "--failures")));
    if (outcome.failedStep)
      lines.push(action(m.next, cli(flags, "state", runId)));
  }
  return lines;
}

const historyStatus = {
  ...reasons,
  succeeded: m.completed,
  pending: m.pending,
  deferred: m.deferred,
  answered: m.answered,
  skipped: m.skipped,
  accepted: m.accepted,
  running: m.running,
  rejected: m.rejected,
  interrupted: m.interrupted,
  started: m.stepStarted,
  committed: m.stepCommitted,
};

function receiptText({ model, modelRef, effort, usage }: AgentFacts) {
  const t = m.effort;
  const level =
    effort?.requested ??
    effort?.effective.value ??
    modelRef?.options?.reasoningEffort;
  const request = `${t.request} ${level ?? t.service_default}`;
  return [
    model,
    effort ? effortText(effort, request) : modelRef && request,
    `${t.reported} ${effort?.reported ?? t.unreported}`,
    `${t.tokens} ${usage?.reasoningTokens ?? t.unreported}`,
  ]
    .filter(Boolean)
    .join("  ");
}

function summary(entry: HistorySummary) {
  switch (entry.type) {
    case "created":
      return [m.runCreated, entry.entryKind, entry.entryId]
        .filter(Boolean)
        .join("  ");
    case "phase":
      if (entry.pause)
        return `${phaseLabels[entry.phase]}  ${entry.pause.type === "user" ? m.userPause : `${m.upgradePause}  ${entry.pause.upgradeId}`}`;
      return entry.continuation && `${m.resumed}  ${entry.continuation.target}`;
    case "question":
      return `${m.question}  ${historyStatus[entry.status]}  ${entry.questionId}`;
    case "answer":
      return `${m.submission}  ${entry.submission === "answered" ? m.submitted : historyStatus[entry.submission]}  ${historyStatus[entry.status]}`;
    case "storage":
      return `${m.file}  ${entry.path}`;
    case "step":
      return `${entry.name}  ${historyStatus[entry.action === "stopped" ? entry.status : entry.action]}`;
    case "boundary":
      return entry.status === "failed" && `${entry.boundary}  ${m.failed}`;
    case "execution":
      return (
        entry.action === "created" && `${m.component}  ${entry.executionId}`
      );
    case "tool-call":
      return `${m.tool}  ${entry.name}  ${historyStatus[entry.status]}`;
    case "finished":
      return `Run  ${historyStatus[entry.status]}`;
    case "interrupted":
      return `${m.interruption}  ${phaseLabels[entry.phase]}`;
    case "unavailable":
      return m.unsupportedRecord;
    case "resume-abandoned":
      return `${m.resumeAbandoned}  ${entry.step}`;
    case "agent-receipt":
      return receiptText(entry);
    case "model-warning":
      return `${m.modelWarning}  ${entry.model}  ${entry.capability}`;
  }
}

type HistoryRead = Extract<
  KernelOperations["history" | "historyDetail"]["result"],
  { status: "found" }
>;
export function historyMark(read: HistoryRead, failures: boolean): Mark {
  if ("execution" in read)
    return read.execution.completion?.result.status === "cancelled"
      ? "cancelled"
      : "info";
  if ("entry" in read) {
    const { type, data } = read.entry;
    if (type === "finished" && data.execution.status === "cancelled")
      return "cancelled";
    if (type === "question" && data.status === "cancelled") return "cancelled";
    if (
      type === "step" &&
      data.action === "stopped" &&
      data.result.status === "cancelled"
    )
      return "cancelled";
    if (type === "tool-call" && data.call.status === "cancelled")
      return "cancelled";
    return "info";
  }
  return failures && read.entries.length ? "failed" : "info";
}

export function historyText(
  read: HistoryRead,
  runId: string,
  flags: Common & { failures: boolean },
  formatStepPath: typeof import("@intloom/loom-sdk/framework").formatStepPath,
) {
  if ("execution" in read) {
    const { executionId, kind, input, completion, stepPath } = read.execution;
    const lines = [
      `${kind}  ${completion ? historyStatus[completion.result.status] : m.noCompletion}  ${executionId}`,
    ];
    if (stepPath) lines.push(`${m.step}  ${formatStepPath(stepPath)}`);
    if (completion?.agent) lines.push(receiptText(completion.agent));
    if (input !== undefined) lines.push(`${m.input}  ${JSON.stringify(input)}`);
    if (completion?.value !== undefined)
      lines.push(`${m.returned}  ${JSON.stringify(completion.value)}`);
    if (completion && "error" in completion.result)
      lines.push(errorText(completion.result.error));
    return preview(
      lines.join("\n"),
      cli(flags, "history", runId, "--execution", executionId, "--json"),
    );
  }
  if ("entry" in read) {
    const { entry } = read;
    const { type, data, historyId } = entry;
    const detail =
      type === "boundary" && data.outcome.status === "failed"
        ? `${data.boundary}\n${errorText(data.outcome.error)}`
        : type === "agent-receipt"
          ? `${receiptText(data.facts)}\n${JSON.stringify(data)}`
          : JSON.stringify(data);
    return preview(
      `${historyId}  ${type}  ${entry.at}${entry.stepPath ? `  ${formatStepPath(entry.stepPath)}` : ""}\n${detail}`,
      cli(flags, "history", runId, "--entry", String(historyId), "--json"),
    );
  }
  if (!read.entries.length) return flags.failures ? m.noFailures : m.noHistory;
  const visible: Line[] = [];
  const remaining = { receipts: 12, events: 12 };
  let failure: number | undefined;
  for (const entry of [...read.entries].reverse()) {
    if (entry.type === "boundary" && entry.status === "failed")
      failure ??= entry.historyId;
    const group = entry.type === "agent-receipt" ? "receipts" : "events";
    if (!remaining[group]) continue;
    const line = summary(entry);
    if (!line) continue;
    remaining[group]--;
    const path =
      entry.type !== "step" && entry.stepPath && formatStepPath(entry.stepPath);
    const text = [entry.historyId, path, line].filter(Boolean).join("  ");
    visible.unshift(
      "status" in entry && entry.status === "cancelled"
        ? { mark: "cancelled", text }
        : text,
    );
  }
  const count = read.entries.length - visible.length;
  visible.unshift(
    m.historyCount({
      label: flags.failures ? m.failures : m.historyHighlights,
      count: visible.length,
    }),
  );
  if (count)
    visible.push(
      action(
        m.moreRecords({ count }),
        cli(
          flags,
          "history",
          runId,
          ...(flags.failures ? ["--failures"] : []),
          "--json",
        ),
      ),
    );
  if (failure)
    visible.push(
      action(m.more, cli(flags, "history", runId, "--entry", String(failure))),
    );
  return visible;
}
