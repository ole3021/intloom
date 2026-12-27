import { isAbsolute } from "node:path";
import { realpath } from "node:fs/promises";
import type { RunPhase, RunState, RunOutcome } from "@intloom/kernel";
import type { CommandContext } from "@stricli/core";
import { buildCommand } from "@stricli/core";
import { runAttention } from "../operations/attention.ts";
import { environment, resumeRun } from "../operations/submit.ts";
import { type EffortFlags, effortOptions, runEffort } from "./effort.ts";
import { common as shared } from "../i18n/common.ts";
import { command as english } from "../i18n/en/command.ts";
import { isTerminal } from "../i18n/resolve.ts";
import { loopText } from "../operations/progress.ts";
import { answer, promptAnswer } from "./answer.ts";
import { clientFor } from "./client.ts";
import { installedName } from "./looms.ts";
import { messages as m } from "./messages.ts";
import {
  argument,
  type Common,
  cli,
  common,
  env,
  flag,
  id,
  oneRun,
  option,
  positiveInteger,
  project,
  requestId,
} from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";
import { canPrompt, loadPrompts, PromptCancelled } from "./prompts.ts";
import { type AcceptedRun, runCommand } from "./run.ts";
import {
  historyMark,
  historyText,
  outcomeText,
  phaseLabels,
  runListText,
  runMark,
  stateText,
} from "./run-text.ts";
import { action, type Line, writeText } from "./terminal.ts";

const phases = Object.keys(phaseLabels) as RunPhase[];
const runs = buildCommand({
  docs: {
    brief: m.runs,
    customUsage: [
      "[--active] [--project DIR] [--loom NAME] [--entry ID] [--limit N] [--json]",
      "--status open --phase running [--cursor CURSOR]",
    ],
    fullDescription: m.runsOverview,
  },
  parameters: {
    flags: {
      ...common,
      active: flag(m.active),
      project,
      loom: option("NAME", m.filterLoom),
      entry: option("ID", m.filterEntry),
      phase: {
        kind: "enum",
        optional: true,
        values: phases,
        brief: m.phase,
      },
      status: {
        kind: "enum",
        optional: true,
        values: ["open", "ended"],
        brief: m.status,
      },
      limit: {
        ...option("N", m.limit),
        parse(input: string) {
          if (!/^\d+$/.test(input) || Number(input) < 1 || Number(input) > 1000)
            throw new UsageError((t) => t.limitError, {
              option: "--limit",
              min: 1,
              max: 1000,
            });
          return Number(input);
        },
      },
      cursor: option("CURSOR", m.cursor),
    },
  },
  func(
    this: CommandContext,
    flags: Common & {
      active: boolean;
      project?: string;
      loom?: string;
      entry?: string;
      phase?: RunPhase;
      status?: "open" | "ended";
      limit?: number;
      cursor?: string;
    },
  ) {
    return perform(this.process, "runs", flags, async (signal) => {
      const { active, loom, cursor, status, phase } = flags;
      const loomId = loom && (await installedName(loom));
      const projectDir = flags.project && (await realpath(flags.project));
      const entryId = flags.entry;
      if (
        entryId &&
        !(await import("@intloom/loom-sdk/framework")).entryIdSchema.safeParse(
          entryId,
        ).success
      )
        throw new UsageError((t) => t.invalidEntry);
      const limit = flags.limit ?? (flags.json ? 100 : 10);
      const client = await clientFor(flags, signal, "read");
      const page = await client.call(
        "runs",
        {
          order: "desc",
          active,
          limit,
          ...(loomId && { loomId }),
          ...(projectDir && { projectDir }),
          ...(entryId && { entryId }),
          ...(phase && { phase }),
          ...(status && { status }),
          ...(cursor && { cursor }),
        },
        signal,
      );
      return report(flags, "runs", page, () => {
        const filters = [
          ...(active ? ["--active"] : []),
          ...(projectDir ? ["--project", projectDir] : []),
          ...(loomId ? ["--loom", loomId] : []),
          ...(entryId ? ["--entry", entryId] : []),
          ...(phase ? ["--phase", phase] : []),
          ...(status ? ["--status", status] : []),
        ];
        if (!page.entries.length && !page.issues?.length)
          return `${m.emptyRuns}  ${filters.join(" ") || m.all}${cursor ? `  ${m.lastPage}` : ""}`;
        const rows: Line[] = [
          `${m.runCount({ count: page.entries.length })}${filters.length ? `  ${filters.join(" ")}` : ""}`,
          ...runListText(page.entries),
          ...(page.issues ?? []).map(
            (issue) => `${issue.runId}  ${m.unsupportedRecord}`,
          ),
        ];
        if (page.nextCursor)
          rows.push(
            action(
              m.nextPage,
              cli(
                flags,
                "runs",
                ...filters,
                "--limit",
                String(limit),
                "--cursor",
                page.nextCursor,
              ),
            ),
          );
        else if (page.entries.length === 1 && page.entries[0])
          rows.push(action(m.view, cli(flags, "state", page.entries[0].runId)));
        return rows;
      });
    });
  },
});

function questionsOf(current: RunState) {
  return current.questions.map(({ questionId, question, status, issues }) => ({
    questionId,
    question,
    status,
    issues,
  }));
}

const state = buildCommand({
  docs: {
    brief: m.state,
    customUsage: ["<RUN_ID> [--questions] [--json]"],
  },
  parameters: {
    flags: { ...common, questions: flag(m.questions) },
    positional: oneRun,
  },
  func(
    this: CommandContext,
    flags: Common & { questions: boolean },
    runId: string,
  ) {
    return perform(this.process, "state", flags, async (signal) => {
      const client = await clientFor(flags, signal, "read");
      const read = await client.call("state", { runId }, signal);
      if (read.status === "not-found")
        return report(
          flags,
          "state",
          read,
          () => `${m.runNotFound}  ${runId}`,
          1,
        );
      const current = read.snapshot.state;
      const value = flags.questions
        ? {
            status: read.status,
            snapshot: {
              state: {
                runId: current.runId,
                entryId: current.entryId,
                entryKind: current.entryKind,
                status: current.status,
                phase: current.phase,
                pause: current.pause,
                workflow: current.workflow,
                resultReady: current.resultReady,
                interruption: current.interruption,
                questions: questionsOf(current),
              },
            },
          }
        : read;
      const mark =
        current.status.kind !== "ended" &&
        (current.interruption || current.questions.length)
          ? "waiting"
          : runMark(current);
      return report({ ...flags, mark }, "state", value, () =>
        stateText(current, flags),
      );
    });
  },
});

const history = buildCommand({
  docs: {
    brief: m.history,
    customUsage: [
      "<RUN_ID> [--failures] [--json]",
      "<RUN_ID> --entry HISTORY_ID",
      "<RUN_ID> --execution EXECUTION_ID",
    ],
    fullDescription: m.historyOverview,
  },
  parameters: {
    flags: {
      ...common,
      failures: flag(m.filterFailures),
      entry: {
        ...option("HISTORY_ID", m.entry),
        parse: positiveInteger,
      },
      execution: option("EXECUTION_ID", m.execution, id),
    },
    positional: oneRun,
  },
  func(
    this: CommandContext,
    flags: Common & { failures: boolean; entry?: number; execution?: string },
    runId: string,
  ) {
    return perform(this.process, "history", flags, async (signal) => {
      const { failures, entry, execution } = flags;
      if ([failures, entry, execution].filter(Boolean).length > 1)
        throw new UsageError((t) => t.historyConflict);
      const client = await clientFor(flags, signal, "read");
      const read = entry
        ? await client.call(
            "historyDetail",
            { runId, historyId: entry },
            signal,
          )
        : execution
          ? await client.call(
              "historyDetail",
              { runId, executionId: execution },
              signal,
            )
          : await (await import("@intloom/kernel/client")).readRunHistory(
              client,
              runId,
              signal,
            );
      if (read.status === "not-found")
        return report(
          flags,
          "history",
          read,
          () =>
            `${entry ? m.noEntry : execution ? m.noExecution : m.runNotFound}  ${entry ?? execution ?? runId}`,
          1,
        );
      const value =
        failures && "entries" in read
          ? {
              ...read,
              entries: read.entries.filter(
                (e) => "status" in e && e.status === "failed",
              ),
            }
          : read;
      const { formatStepPath } = await import("@intloom/loom-sdk/framework");
      return report(
        { ...flags, mark: historyMark(value, failures) },
        "history",
        value,
        () => historyText(value, runId, flags, formatStepPath),
      );
    });
  },
});

const locations = {
  "not-found": m.runNotFound,
  "not-recorded": m.fileNotRecorded,
  "outside-work-dir": m.fileOutside,
  unavailable: m.fileUnavailable,
};
const result = buildCommand({
  docs: {
    brief: m.result,
    customUsage: [
      "<RUN_ID> [--value | --files | --outputs] [--json]",
      "<RUN_ID> --locate ABS_PATH [--json]",
    ],
    fullDescription: m.resultOverview,
  },
  parameters: {
    flags: {
      ...common,
      value: flag(m.value),
      files: flag(m.files),
      outputs: flag(m.outputs),
      locate: option("ABS_PATH", m.locate),
    },
    positional: oneRun,
  },
  func(
    this: CommandContext,
    flags: Common & {
      value: boolean;
      files: boolean;
      outputs: boolean;
      locate?: string;
    },
    runId: string,
  ) {
    return perform(this.process, "result", flags, async (signal) => {
      const { value, files, outputs, locate } = flags;
      if ([value, files, outputs, locate].filter(Boolean).length > 1)
        throw new UsageError((t) => t.resultConflict);
      if (locate && !isAbsolute(locate))
        throw new UsageError((t) => t.locateAbsolute, {
          option: "--locate",
        });
      const client = await clientFor(flags, signal, "read");
      if (locate) {
        const location = await client.call(
          "locateRunFile",
          { runId, path: locate },
          signal,
        );
        return report(
          {
            ...flags,
            mark: location.status === "available" ? "done" : "failed",
          },
          "result",
          location,
          () =>
            location.status === "available"
              ? `${m.readable}  ${location.path}`
              : `${locations[location.status]}  ${location.status === "not-found" ? runId : locate}`,
          location.status === "available" ? 0 : 1,
        );
      }
      const read = await client.call("result", { runId }, signal);
      if (read.status === "not-found")
        return report(
          flags,
          "result",
          read,
          () => `${m.runNotFound}  ${runId}`,
          1,
        );
      if (read.status === "not-ready")
        return report(
          flags,
          "result",
          read,
          () => [m.notReady, action(m.next, cli(flags, "state", runId))],
          3,
        );
      const field = value
        ? "value"
        : files
          ? "files"
          : outputs
            ? "outputs"
            : undefined;
      return reportOutcome(flags, "result", read.outcome, field);
    });
  },
});

async function reportOutcome(
  flags: Common,
  command: "result" | "wait" | "run",
  outcome: RunOutcome,
  field?: "value" | "files" | "outputs",
  submission?: { runId: string; requestId: string },
) {
  const { readLoomOutcome } = await import("@intloom/loom-sdk");
  const { reason } = outcome.status;
  const projected = field
    ? {
        status: "ready",
        outcome: {
          runId: outcome.runId,
          status: outcome.status,
          error: outcome.error,
          [field]: outcome[field],
        },
      }
    : { status: "ready", outcome, ...(command !== "result" && { reason }) };
  return report(
    {
      ...flags,
      mark: reason === "completed" ? "done" : reason,
    },
    command,
    projected,
    () => outcomeText(outcome, flags, readLoomOutcome, field ?? command),
    reason === "completed" ? 0 : 1,
    submission,
  );
}

const wait = buildCommand({
  docs: {
    brief: m.wait,
    customUsage: ["<RUN_ID> [--timeout SECONDS] [--json]"],
  },
  parameters: {
    flags: {
      ...common,
      timeout: {
        ...option("SECONDS", m.timeout),
        parse(value: string) {
          const seconds = positiveInteger(value);
          if (seconds * 1000 > 2_147_483_647)
            throw new UsageError((t) => t.timeoutRange);
          return seconds;
        },
      },
    },
    positional: oneRun,
  },
  func(
    this: CommandContext,
    flags: Common & { timeout?: number },
    runId: string,
  ) {
    return perform(
      this.process,
      "wait",
      { ...flags, foregroundId: runId },
      (interrupt) => waitFor(flags, runId, interrupt),
    );
  },
});

async function waitFor(
  flags: Common & { timeout?: number },
  runId: string,
  interrupt: AbortSignal,
  accepted?: AcceptedRun,
) {
  const command = accepted ? "run" : "wait";
  const submission = accepted && { runId, requestId: accepted.requestId };
  const showProgress = !flags.json && isTerminal;
  let lastProgress: string | undefined;
  const signal = flags.timeout
    ? AbortSignal.any([interrupt, AbortSignal.timeout(flags.timeout * 1000)])
    : interrupt;
  try {
    const { observeRun, probeKernel } = await import("@intloom/kernel/client");
    let client = accepted?.client ?? (await clientFor(flags, signal, "read"));
    let read = await client.call("result", { runId }, signal);
    while (read.status === "not-ready") {
      for await (const { state } of observeRun(client, runId, {
        signal,
        onDisconnect() {
          if (showProgress) writeText(shared.disconnected, 3);
        },
        async reconnect() {
          const next = await probeKernel(
            { dataDir: client.info.dataDir },
            signal,
          );
          if (next) client = next;
          else if (accepted)
            throw new Error((flags.json ? english : m).notStarted);
          return next;
        },
      })) {
        if (state.status.kind === "ended") break;
        if (showProgress && state.phase === "running") {
          const step = state.workflow?.label;
          const loop = state.workflow?.loop?.label && loopText(state);
          const progress =
            [loop, step].filter(Boolean).join("  ") ||
            (!lastProgress &&
              (state.entryName ?? state.displayName ?? m.running));
          if (progress && progress !== lastProgress) {
            writeText(progress, 3, "info");
            lastProgress = progress;
          }
        }
        const reason = runAttention(state);
        if (!reason) continue;
        const question = state.questions[0];
        if (
          reason === "question" &&
          accepted?.prompt &&
          question &&
          !state.questions.some((item) => item.status === "deferred")
        ) {
          if (question.issues.length)
            writeText(
              [
                m.correctAnswer,
                ...question.issues.map((issue) => issue.message),
              ],
              2,
              "invalid",
            );
          const answer = await promptAnswer(question, await accepted.prompt());
          const receipt = await client.call(
            "answer",
            { questionId: question.questionId, answer },
            signal,
          );
          if (receipt.status === "accepted" && receipt.resumeRequired) {
            writeText(
              [m.resumeRequired, action(m.next, cli(flags, "resume", runId))],
              3,
            );
            return 3;
          }
          // Restart from a fresh snapshot so queued updates cannot prompt for a stale question.
          break;
        }
        return report(
          flags,
          command,
          {
            status: "not-ready",
            reason,
            runId,
            entryId: state.entryId,
            entryKind: state.entryKind,
            phase: state.phase,
            pause: state.pause,
            interruption: state.interruption,
            workflow: state.workflow,
            questions: questionsOf(state),
          },
          () => {
            if (reason === "question")
              return [
                ...stateText(state, { ...flags, questions: true }),
                action(m.viewResult, cli(flags, "wait", runId)),
              ];
            const message =
              reason === "paused"
                ? m.paused
                : state.interruption
                  ? `${m.interrupted}  ${state.interruption.reason}`
                  : m.resumeRequired;
            return [
              message,
              action(
                m.next,
                cli(flags, state.resumeReason ? "resume" : "state", runId),
              ),
            ];
          },
          3,
          submission,
        );
      }
      signal.throwIfAborted();
      read = await client.call("result", { runId }, signal);
    }
    if (read.status === "not-found")
      return report(
        flags,
        command,
        { ...read, reason: read.status, runId },
        () => `${m.runNotFound}  ${runId}`,
        1,
        submission,
      );
    return reportOutcome(flags, command, read.outcome, undefined, submission);
  } catch (error) {
    if (interrupt.aborted || !signal.aborted) throw error;
    return report(
      flags,
      command,
      { status: "not-ready", reason: "timeout", runId },
      () => [m.timedOut, action(m.next, cli(flags, "state", runId))],
      3,
      submission,
    );
  }
}

const cancellation = {
  requested: m.cancelRequested,
  "already-requested": m.cancelAlready,
  finalizing: m.finishing,
  ended: m.finished,
};
const cancel = buildCommand({
  docs: { brief: m.cancel },
  parameters: { flags: common, positional: oneRun },
  func(this: CommandContext, flags: Common, runId: string) {
    return perform(this.process, "cancel", flags, async (signal) => {
      const client = await clientFor(flags, signal, "read");
      const read = await client.call("cancel", { runId }, signal);
      if (read.status === "not-found")
        return report(
          flags,
          "cancel",
          read,
          () => `${m.runNotFound}  ${runId}`,
          1,
        );
      const label = cancellation[read.status];
      return report(
        { ...flags, mark: read.status === "ended" ? "info" : "waiting" },
        "cancel",
        read,
        () => [
          `${label}  ${runId}`,
          action(m.next, cli(flags, "result", runId)),
        ],
      );
    });
  },
});

const pause = buildCommand({
  docs: { brief: m.pause, fullDescription: m.retryRisk },
  parameters: { flags: common, positional: oneRun },
  func(this: CommandContext, flags: Common, runId: string) {
    return perform(this.process, "pause", flags, async (signal) => {
      const client = await clientFor(flags, signal, "read");
      const receipt = await client.call("pause", { runId }, signal);
      return report({ ...flags, mark: "waiting" }, "pause", receipt, () => [
        `${m.paused}  ${runId}`,
        m.retryRisk,
        action(m.next, cli(flags, "resume", runId)),
      ]);
    });
  },
});

const abandon = buildCommand({
  docs: {
    brief: m.abandon,
    customUsage: ["<RUN_ID> --confirm [--json]"],
    fullDescription: m.abandonWarning,
  },
  parameters: {
    flags: { ...common, confirm: flag(m.abandonWarning) },
    positional: oneRun,
  },
  func(
    this: CommandContext,
    flags: Common & { confirm: boolean },
    runId: string,
  ) {
    return perform(this.process, "abandon", flags, async (signal) => {
      if (!flags.confirm) {
        if (!canPrompt(flags)) throw new UsageError((t) => t.confirmAbandon);
        const prompt = await loadPrompts("abandon", signal);
        if (
          !(await prompt.one(`${runId}\n${m.abandonWarning}`, [
            { value: false, label: m.no },
            { value: true, label: m.yes },
          ]))
        )
          throw new PromptCancelled();
      }
      const client = await clientFor(flags, signal, "read");
      const receipt = await client.call(
        "abandonResume",
        { runId, confirmed: true },
        signal,
      );
      return report({ ...flags, mark: "done" }, "abandon", receipt, () => [
        `${m.resumeAbandoned}  ${runId}`,
        action(m.next, cli(flags, "result", runId)),
      ]);
    });
  },
});

const resume = buildCommand({
  docs: {
    brief: m.resume,
    customUsage: [
      "<RUN_ID> [--env NAME]... [--json]",
      "<RUN_ID> --clear-effort",
      "<RUN_ID> --effort low --step-effort review=high",
    ],
    fullDescription: m.resumeOverview,
  },
  parameters: {
    flags: {
      ...common,
      env,
      ...effortOptions,
      clearEffort: flag(m.clearEffort),
    },
    positional: oneRun,
  },
  func(
    this: CommandContext,
    flags: Common & EffortFlags & { env?: string[]; clearEffort: boolean },
    runId: string,
  ) {
    return perform(this.process, "resume", flags, async (signal) => {
      const effort = await runEffort(flags);
      if (flags.clearEffort && effort.reasoningEffort)
        throw new UsageError((t) => t.clearEffortConflict);
      const runEnv = environment(flags.env);
      const client = await clientFor(flags, signal);
      const receipt = await resumeRun(
        client,
        {
          runId,
          ...runEnv,
          ...(flags.clearEffort ? { reasoningEffort: null } : effort),
        },
        signal,
      );
      return report(flags, "resume", receipt, () => [
        `${m.resumed}  ${receipt.runId}`,
        action(m.next, cli(flags, "state", receipt.runId)),
      ]);
    });
  },
});

const receipt = buildCommand({
  docs: { brief: m.receipt, fullDescription: m.receiptOverview },
  parameters: {
    flags: common,
    positional: {
      kind: "tuple",
      parameters: [argument("REQUEST_ID", m.requestId, requestId)],
    },
  },
  func(this: CommandContext, flags: Common, requestId: string) {
    return perform(this.process, "receipt", flags, async (signal) => {
      const client = await clientFor(flags, signal, "read");
      const read = await client.call("receipt", { requestId }, signal);
      if (read.status === "not-found")
        return report(
          { ...flags, mark: "waiting" },
          "receipt",
          read,
          () => [
            m.receiptPending,
            action(m.checkReceipt, cli(flags, "receipt", requestId)),
          ],
          1,
        );
      return report(flags, "receipt", read, () => [
        `${m.accepted}  ${read.runId}`,
        `${m.requestIdLabel}  ${read.requestId}`,
        action(m.next, cli(flags, "state", read.runId)),
      ]);
    });
  },
});

export const runCommands = {
  run: runCommand(waitFor),
  receipt,
  runs,
  state,
  answer,
  wait,
  history,
  result,
  cancel,
  pause,
  abandon,
  resume,
};
