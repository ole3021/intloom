import { basename, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { RunState, RunOutcome } from "@intloom/kernel";
import type { HistoryDetailInput } from "@intloom/kernel/protocol";
import { readLoomOutcome } from "@intloom/loom-sdk";
import { color, Line } from "../ui/chrome.tsx";
import { date, t } from "../ui/messages.ts";
import { plain, project, status } from "../session/model.ts";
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
export function Outcome({ result }: { result: RunOutcome | undefined }) {
  if (!result)
    return (
      <box flexGrow={1}>
        <Line fg={color.muted}>{t.notReady}</Line>
      </box>
    );
  const business = readLoomOutcome(result.value);
  const [firstFile] = result.files;
  const lines = business
    ? [
        business.summary,
        ...(business.items ?? []).map((item) =>
          [
            item.label,
            item.text,
            item.path &&
              `${t.businessPath}  ${resolve(result.workDir, item.path)}`,
          ]
            .filter(Boolean)
            .join("\n"),
        ),
        business.data !== undefined ? json(business.data) : "",
      ]
    : [typeof result.value === "string" ? result.value : json(result.value)];
  return (
    <scrollbox focused flexGrow={1} minHeight={0} scrollX={false}>
      <Line fg={result.error ? color.failed : color.focus}>
        {`${t.conclusion}   ${t[result.status.reason]}`}
      </Line>
      {firstFile ? (
        <Line fg={color.ink}>
          {`${t.filesKey} (${result.files.length})  ${plain(basename(firstFile.path))}`}
        </Line>
      ) : (
        <Line fg={color.muted}>{common.noDelivery}</Line>
      )}
      {result.failedStep && (
        <Line fg={color.failed}>{`${t.failedStep}  ${result.failedStep}`}</Line>
      )}
      {result.error && (
        <text fg={color.failed} wrapMode="char">
          {busyMessage(result.error.details) ?? result.error.message}
        </text>
      )}
      {result.value !== undefined && (
        <box flexShrink={0}>
          <Line fg={color.focus}>{t.business}</Line>
          <text fg={color.ink} wrapMode="char">
            {stripVTControlCharacters(lines.join("\n"))}
          </text>
        </box>
      )}
      {result.error && (
        <text fg={color.muted} wrapMode="char">
          {json(result.error)}
        </text>
      )}
      <text marginTop={1} fg={color.muted} wrapMode="char">
        {`${t.workDir}  ${result.workDir}`}
      </text>
      {result.files.length > 0 && (
        <text fg={color.ink} wrapMode="char">
          {result.files.map((file) => file.path).join("\n")}
        </text>
      )}
      <text
        fg={
          result.outputs.status === "incomplete" ? color.pending : color.muted
        }
        wrapMode="char"
      >
        {t.outputs +
          "  " +
          t[result.outputs.status] +
          (result.outputs.status !== "none" ? `\n${json(result.outputs)}` : "")}
      </text>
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
