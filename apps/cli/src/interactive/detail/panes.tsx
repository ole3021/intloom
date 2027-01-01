import { basename, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { RunState, RunOutcome } from "@intloom/kernel";
import type { HistoryDetailInput } from "@intloom/kernel/protocol";
import { readLoomOutcome } from "@intloom/loom-sdk";
import { color, Line } from "../ui/chrome.tsx";
import { date, t } from "../ui/messages.ts";
import { plain, project, status, valueText } from "../session/model.ts";
import type { Navigation } from "../navigation.ts";
import { busyMessage, common } from "../../i18n/common.ts";
import { useRead } from "../read.ts";
import { receiptLines } from "./run.ts";
import { progressText, stepText } from "../../operations/progress.ts";

export function Context({
  state,
  focused,
}: {
  state: RunState;
  focused: boolean;
}) {
  const usage = [];
  for (const name of [
    "inputTokens",
    "outputTokens",
    "reasoningTokens",
    "totalTokens",
  ] as const) {
    const row = state.usage[name];
    if (row)
      usage.push(
        `${t.tokens[name]}  ${row.known}  (${row.reportedBy}/${state.agentExecutionCount})`,
      );
  }
  const workflow = state.workflow;
  const description = [
    state.runId,
    `${t.binding}  ${state.loom.name}@${state.loom.version}  ·  ${state.loom.source}`,
    state.entryId,
    state.loom.directory,
    state.loom.buildId && `${t.buildId}  ${state.loom.buildId}`,
    project(state),
    "",
    status(state),
    state.pause?.type === "upgrade"
      ? `${t.upgradePause}  ${state.pause.upgradeId}`
      : state.pause
        ? t.userPause
        : undefined,
    state.resumeAbandonedAt &&
      `${t.resumeAbandoned}  ${date(state.resumeAbandonedAt)}`,
    ...progressText(state),
    ...usage,
    `${t.created}  ${date(state.createdAt)}`,
    `${t.updated}  ${date(state.updatedAt)}`,
    `${t.files}  ${state.files.length}`,
    workflow &&
      [t.step, workflow.previous, stepText(workflow, true)]
        .filter(Boolean)
        .join("  "),
    state.interruption?.reason,
    state.executions.length
      ? `${t.executions}  ${state.executions.length}`
      : "",
  ]
    .filter((value) => value !== undefined)
    .join("\n");
  return (
    <>
      <Line fg={focused ? color.focus : color.muted}>
        {(focused ? "› " : "") + t.context}
      </Line>
      <scrollbox focused={focused} flexGrow={1} minHeight={0} scrollX={false}>
        <text fg={color.ink} wrapMode="char">
          {stripVTControlCharacters(description)}
        </text>
      </scrollbox>
    </>
  );
}

function json(value: unknown) {
  return JSON.stringify(value, null, 2);
}
export function Outcome({
  result,
  summary,
  focused,
}: {
  result: RunOutcome | undefined;
  summary: boolean;
  focused: boolean;
}) {
  if (!result)
    return (
      <box flexGrow={1}>
        <Line fg={color.muted}>{t.notReady}</Line>
      </box>
    );
  const { error, failedStep, files, outputs, value, workDir } = result;
  const business = readLoomOutcome(value);
  const message = error && (busyMessage(error.details) ?? error.message);
  if (summary) {
    const [file] = files;
    const [issue] = outputs.issues;
    return (
      <box flexGrow={1} minHeight={0} overflow="hidden">
        <Line fg={error ? color.failed : color.focus}>
          {error
            ? [t[result.status.reason], failedStep && plain(failedStep)]
                .filter(Boolean)
                .join("  ·  ")
            : t.business}
        </Line>
        <text
          fg={error ? color.failed : color.ink}
          wrapMode="word"
          maxHeight={4}
          minHeight={1}
        >
          {stripVTControlCharacters(
            message ?? business?.summary ?? valueText(value),
          )}
        </text>
        <box flexShrink={0} marginTop={1}>
          {file ? (
            <Line>{`${t.filesKey} (${files.length})  ${plain(basename(file.path))}`}</Line>
          ) : (
            <Line fg={color.muted}>{common.noDelivery}</Line>
          )}
          {issue && (
            <Line fg={color.pending}>
              {`! ${t.incompleteCheck} · ${plain(issue.name)}  ${plain(issue.reason)}`}
            </Line>
          )}
        </box>
      </box>
    );
  }
  const lines = business
    ? [
        business.summary,
        ...(business.items ?? []).map((item) =>
          [
            item.label,
            item.text,
            item.path && `${t.businessPath}  ${resolve(workDir, item.path)}`,
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        ...(business.data === undefined ? [] : [json(business.data)]),
      ]
    : [valueText(value, true)];
  return (
    <scrollbox focused={focused} flexGrow={1} minHeight={0} scrollX={false}>
      {error && (
        <box flexShrink={0} marginBottom={1}>
          {failedStep && (
            <Line
              fg={color.failed}
            >{`${t.failedStep}  ${plain(failedStep)}`}</Line>
          )}
          <text fg={color.failed} wrapMode="char">
            {stripVTControlCharacters(message ?? "")}
          </text>
        </box>
      )}
      <Line fg={color.focus}>{t.business}</Line>
      <text fg={color.ink} wrapMode="char">
        {stripVTControlCharacters(lines.join("\n"))}
      </text>
      <box flexShrink={0} marginY={1}>
        <Line fg={color.focus}>{`${t.delivery}  ${files.length}`}</Line>
        <text fg={color.ink} wrapMode="char">
          {files.length
            ? files
                .map(
                  (file) =>
                    `${file.change === "created" ? t.written : t.overwritten}  ${plain(file.path)}`,
                )
                .join("\n")
            : common.noDelivery}
        </text>
      </box>
      <Line fg={outputs.status === "incomplete" ? color.pending : color.focus}>
        {`${t.check}  ${t[outputs.status]}`}
      </Line>
      {outputs.issues.length > 0 && (
        <text fg={color.pending} wrapMode="char">
          {outputs.issues
            .map(({ name, reason, path }) =>
              plain(`${name}  ${reason}  ${path}`),
            )
            .join("\n")}
        </text>
      )}
      {(Object.keys(outputs.result).length > 0 ||
        Object.keys(outputs.current).length > 0) && (
        <text fg={color.muted} wrapMode="char">
          {json({ result: outputs.result, current: outputs.current })}
        </text>
      )}
      <text marginTop={1} fg={color.muted} wrapMode="char">
        {`${t.workDir}  ${plain(workDir)}`}
      </text>
      {error && (
        <text fg={color.muted} wrapMode="char">
          {json(error)}
        </text>
      )}
    </scrollbox>
  );
}

export function RecordDetail({
  nav,
  input,
}: {
  nav: Navigation;
  input: HistoryDetailInput;
}) {
  const { data, error } = useRead(JSON.stringify(input), () =>
    nav.api.historyDetail(input),
  );
  const entry =
    data?.status === "found"
      ? "entry" in data
        ? data.entry
        : data.execution
      : undefined;
  const facts =
    entry &&
    ("type" in entry
      ? entry.type === "agent-receipt"
        ? entry.data.facts
        : undefined
      : entry.completion?.agent);
  return (
    <scrollbox focused flexGrow={1} minHeight={0} scrollX={false}>
      <Line fg={color.focus}>
        {input.executionId
          ? t.executionDetail
          : `${t.history}  #${input.historyId}`}
      </Line>
      {facts && (
        <text fg={color.ink} wrapMode="char" marginBottom={1}>
          {stripVTControlCharacters(receiptLines(facts, "detail").join("\n"))}
        </text>
      )}
      <text fg={error ? color.failed : color.ink} wrapMode="char">
        {error ?? (entry ? json(entry) : data ? t.notFound : t.loading)}
      </text>
    </scrollbox>
  );
}
