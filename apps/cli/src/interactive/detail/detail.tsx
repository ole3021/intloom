import { useRef, useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import type {
  HistoryDetailInput,
  RunHit,
  RunEffort,
} from "@intloom/kernel/protocol";
import { common } from "../../i18n/common.ts";
import { stepText } from "../../operations/progress.ts";
import type { RunView } from "../../operations/workspace.ts";
import {
  color,
  Field,
  Footer,
  KeyHints,
  Line,
  Menu,
  useSingleKey,
} from "../ui/chrome.tsx";
import { useRead } from "../read.ts";
import { adjustment, effortNote, EffortEditor } from "../setup/effort.tsx";
import { envNames, inputError } from "../setup/inputs.ts";
import { date, t } from "../ui/messages.ts";
import { move, pending, plain, slot, status, title } from "../session/model.ts";
import type { Navigation } from "../navigation.ts";
import { Context, Outcome, RecordDetail } from "./panes.tsx";
import { QuestionForm } from "./question.tsx";
import { eventName, fact, rerun, useRun } from "./run.ts";

type DetailProps = { nav: Navigation; runId: string; hit: RunHit | undefined };
export function Detail({ nav, runId, hit }: DetailProps) {
  const { view, error, refresh } = useRun(nav.api, runId);
  useSingleKey((key) => {
    if (view) return;
    if (key.name === "escape") nav.back();
    if (key.name === "return" || key.name === "u") refresh();
  });
  if (!view)
    return (
      <>
        <box flexGrow={1}>
          <Line>{runId}</Line>
          <text fg={error ? color.failed : color.muted}>
            {error || t.loading}
          </text>
        </box>
        <Footer hints={[error ? t.retry : t.refresh, t.back]} />
      </>
    );
  return (
    <RunDetail
      nav={nav}
      runId={runId}
      hit={hit}
      view={view}
      error={error}
      refresh={refresh}
    />
  );
}
type Panel = "summary" | "history" | "logs" | "result" | "files" | "context";
type Region = "content" | "context" | "interaction";
type Modal = "help" | "stop" | "resume" | "pause" | "abandon";
function RunDetail({
  nav,
  runId,
  hit,
  view,
  error,
  refresh,
}: DetailProps & { view: RunView; error: string; refresh: () => void }) {
  const { state, history, outcome } = view;
  const questions = pending(state);
  const disconnected = !!(view.disconnected || error);
  const { width, height } = useTerminalDimensions();
  const [panels, setPanels] = useState<Panel[]>([]);
  const [showContext, setShowContext] = useState<boolean>();
  const [focus, setFocus] = useState<Region>(() =>
    questions.length &&
    (!hit || hit.source === "question" || hit.source === "run")
      ? "interaction"
      : "content",
  );
  const [questionId, setQuestionId] = useState(
    hit?.source === "question"
      ? hit.questionId
      : questions.length === 1
        ? questions[0]?.questionId
        : undefined,
  );
  const [record, setRecord] = useState<HistoryDetailInput | undefined>(() => {
    if (hit?.source !== "receipt") return;
    const historyId =
      hit.historyId ??
      history.find(
        (entry) =>
          entry.type === "answer" &&
          entry.questionId === hit.questionId &&
          entry.status === "accepted" &&
          entry.submission === "answered",
      )?.historyId ??
      history.find(
        (entry) => "questionId" in entry && entry.questionId === hit.questionId,
      )?.historyId;
    return historyId === undefined ? undefined : { runId, historyId };
  });
  const [modal, setModal] = useState<Modal>();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState("");
  const [historyId, setHistoryId] = useState<number>();
  const [fileIndex, setFileIndex] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [env, setEnv] = useState("");
  const [resumeEffort, setResumeEffort] = useState<RunEffort | null>();
  const [adjusting, setAdjusting] = useState(false);
  const preview = useRead(
    JSON.stringify({ runId, resumeEffort }),
    modal === "resume" && (state.workflow?.next || state.phase === "paused")
      ? () =>
          nav.api.previewResume({
            runId,
            ...(resumeEffort !== undefined && {
              reasoningEffort: resumeEffort,
            }),
          })
      : undefined,
  );
  const plan = preview.data?.effortPlan;
  const warning =
    plan?.find((row) => row.issue) ?? plan?.find((row) => effortNote(row));
  const lock = useRef(false);
  const activePanel =
    panels.at(-1) ??
    (hit?.source === "file"
      ? "files"
      : hit?.source === "receipt"
        ? "history"
        : outcome
          ? "summary"
          : "history");
  const files = outcome?.files ?? state.files;
  const inFiles = activePanel === "files";
  const file = files[fileIndex];
  const summary = activePanel === "summary";
  const showingOutcome =
    !!outcome && !record && (summary || activePanel === "result");
  const side =
    width >= 112 &&
    height >= 22 &&
    (showContext ?? !showingOutcome) &&
    activePanel !== "context";
  const region =
    (focus === "context" && !side) ||
    (focus === "interaction" && showingOutcome)
      ? "content"
      : focus;
  const interaction =
    region === "interaction" && questions.length > 0 && !disconnected;
  const question = questions.find((q) => q.questionId === questionId);
  const stream = activePanel === "history" || activePanel === "logs";
  const items = !stream
    ? []
    : activePanel === "history"
      ? history
      : history.filter((item) =>
          [
            "execution",
            "tool-call",
            "agent-receipt",
            "step",
            "model-warning",
            "boundary",
            "interrupted",
            "process",
          ].includes(item.type),
        );
  const types = ["", ...new Set(items.map((item) => item.type))];
  const timeline = items.filter(
    (item) =>
      (!filter || item.type === filter) &&
      [
        item.type,
        eventName(item),
        item.executionId,
        item.historyId,
        ...fact(item),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const selectedIndex =
    historyId === undefined
      ? timeline.length - 1
      : Math.max(
          0,
          timeline.findIndex((item) => item.historyId === historyId),
        );
  const selected = timeline[selectedIndex];
  const page = Math.max(1, height - (interaction ? 21 : 14));
  const first = slot(
    inFiles ? fileIndex : selectedIndex,
    inFiles ? files.length : timeline.length,
    page,
  );
  const canCancel =
    !disconnected &&
    state.status.kind === "open" &&
    ["preparing", "running", "pausing", "paused"].includes(state.phase) &&
    !state.interruption;
  const canPause =
    canCancel &&
    state.entryKind === "workflow" &&
    state.workflow?.next !== null &&
    (state.phase === "preparing" || state.phase === "running");
  const canAbandon = !disconnected && state.resumeReason === "failure";
  const answered = state.resumeReason === "answer";
  const tryResume = !disconnected && !!state.resumeReason;
  const created = history.find((item) => item.type === "created");
  const controls = [
    ...(questions.length && !disconnected ? [t.answerKey] : []),
    ...(canPause ? [t.pauseKey] : []),
    ...(tryResume ? [t.resumeKey] : []),
    ...(canAbandon ? [t.abandonKey] : []),
    ...(canCancel ? [t.cancelKey] : []),
    ...(files.length && !inFiles ? [t.filesKey] : []),
    ...(outcome && !inFiles && activePanel !== "result" ? [t.resultKey] : []),
    t.historyKey,
    t.logsKey,
    t.contextKey,
    ...(created && !disconnected ? [t.rerunKey] : []),
  ];
  function panel(next: Panel) {
    if (next !== activePanel) setPanels((previous) => [...previous, next]);
    setRecord(undefined);
    setFocus("content");
    setNotice("");
    setQuery("");
    setFilter("");
    setHistoryId(undefined);
  }
  function answer() {
    setFocus("interaction");
    setQuestionId(
      questions.length === 1 ? questions[0]?.questionId : undefined,
    );
  }

  async function perform(
    action: Exclude<Modal, "help"> | "locate" | "open" | "rerun",
  ) {
    if (lock.current || disconnected) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      if (action === "stop") {
        const result = await nav.api.cancel(runId);
        setNotice(t[result.status]);
        refresh();
      } else if (action === "pause" || action === "abandon") {
        await nav.api[action](runId);
        setNotice(action === "pause" ? t.paused : t.resumeAbandoned);
        refresh();
      } else if (action === "resume") {
        await nav.api.resume(runId, envNames(env), resumeEffort);
        setEnv("");
        panel("history");
        setNotice(t.resumed);
        refresh();
      } else if (action === "rerun" && created)
        await rerun(nav, state, created);
      else if (file && action === "locate") {
        const location = await nav.api.locateFile(runId, file.path);
        setNotice(
          location.status === "available"
            ? `${t.available}  ${location.path}`
            : common.file(location.status),
        );
      } else if (file && action === "open") {
        await nav.api.openFile(runId, file.path);
        setNotice(`${t.opened}  ${file.path}`);
      }
    } catch (cause) {
      setNotice(inputError(cause));
      if (
        action === "resume" ||
        action === "stop" ||
        action === "pause" ||
        action === "abandon"
      )
        refresh();
    } finally {
      lock.current = false;
      setBusy(false);
      setModal(undefined);
    }
  }
  useSingleKey((key) => {
    if (busy) return;
    const name = key.name;
    if (adjusting) {
      if (!preview.data && name === "escape") setAdjusting(false);
      return;
    }
    if (modal) {
      if (editing) {
        if (name === "escape" || name === "tab") {
          key.preventDefault();
          setEditing(false);
        }
        return;
      }
      if (
        name === "escape" ||
        name === "return" ||
        name === "n" ||
        (modal === "help" && key.sequence === ".")
      ) {
        key.preventDefault();
        setModal(undefined);
        return;
      }
      if (name === "e" && modal === "resume") setEditing(true);
      if (name === "f" && modal === "resume" && plan?.length)
        setAdjusting(true);
      if (name === "y" && modal !== "help") {
        const allowed = {
          resume: tryResume,
          stop: canCancel,
          pause: canPause,
          abandon: canAbandon,
        };
        if (allowed[modal]) void perform(modal);
        else setModal(undefined);
      }
      return;
    }
    if (interaction) {
      if (
        !question &&
        (name === "escape" || name === "tab" || name === "[" || name === "]")
      ) {
        key.preventDefault();
        setFocus("content");
      }
      return;
    }
    if (searching) {
      if (name === "escape" || name === "down") {
        key.preventDefault();
        setSearching(false);
        if (name === "escape") setQuery("");
      }
      return;
    }
    if (name === "escape") {
      key.preventDefault();
      if (record) setRecord(undefined);
      else if (region !== "content") setFocus("content");
      else if (query) setQuery("");
      else if (panels.length) setPanels((previous) => previous.slice(0, -1));
      else nav.back();
      return;
    }
    if (key.sequence === ".") {
      setModal("help");
      return;
    }
    if (name === "u") {
      refresh();
      return;
    }
    if (record) return;
    if (name === "tab" || name === "[" || name === "]") {
      key.preventDefault();
      const sections: Region[] = ["content"];
      if (side) sections.push("context");
      if (!showingOutcome) sections.push("interaction");
      const index =
        (sections.indexOf(region) + (name === "[" ? -1 : 1) + sections.length) %
        sections.length;
      const next = sections[index] ?? "content";
      if (next === "interaction" && questions.length) answer();
      else setFocus(next);
      return;
    }
    if (name === "a" && questions.length && !disconnected) {
      answer();
      return;
    }
    if (name === "c") {
      if (width >= 112 && height >= 22) {
        setShowContext(!side);
        setFocus("content");
      } else panel("context");
      return;
    }
    if (name === "h") {
      panel("history");
      return;
    }
    if (name === "l" || name === "i") {
      panel("logs");
      return;
    }
    if (name === "f") {
      panel("files");
      return;
    }
    if (
      (name === "o" && !inFiles) ||
      (summary && region === "content" && name === "return")
    ) {
      panel("result");
      return;
    }
    if (name === "x" && canCancel) setModal("stop");
    if (name === "p" && canPause) setModal("pause");
    if (name === "b" && canAbandon) setModal("abandon");
    if (name === "r" && tryResume) {
      setResumeEffort(undefined);
      setModal("resume");
    }
    if (name === "n" && created && !disconnected) void perform("rerun");
    if (region !== "content") return;
    const delta = move(name, page);
    if (inFiles) {
      if (delta) {
        setFileIndex(
          Math.max(0, Math.min(files.length - 1, fileIndex + delta)),
        );
        setNotice("");
      }
      if (name === "return" && file) void perform("locate");
      if (name === "o" && file) void perform("open");
      return;
    }
    if (!stream) return;
    if (delta) {
      const index = Math.max(
        0,
        Math.min(timeline.length - 1, selectedIndex + delta),
      );
      setHistoryId(timeline[index]?.historyId);
    }
    if (name === "g")
      setHistoryId(historyId === undefined ? selected?.historyId : undefined);
    if (name === "t")
      setFilter(types[(types.indexOf(filter) + 1) % types.length] ?? "");
    if (key.sequence === "/") {
      key.preventDefault();
      setSearching(true);
    }
    if (name === "return" && selected)
      setRecord({ runId, historyId: selected.historyId });
    if (name === "e" && selected?.executionId)
      setRecord({ runId, executionId: selected.executionId });
  });
  if (adjusting)
    return preview.data ? (
      <EffortEditor
        value={preview.data.reasoningEffort}
        plan={preview.data.effortPlan}
        models={preview.data.effectiveModels}
        loading={false}
        change={(next) => setResumeEffort(next ?? null)}
        back={() => setAdjusting(false)}
      />
    ) : (
      <>
        <box flexGrow={1}>
          <Line fg={preview.error ? color.failed : color.muted}>
            {preview.error ?? t.loading}
          </Line>
        </box>
        <Footer hints={[t.back]} />
      </>
    );
  const pageHints = record
    ? [t.scroll]
    : region === "interaction"
      ? controls
      : region === "context"
        ? [t.scroll]
        : showingOutcome
          ? [
              ...(summary ? [t.details] : [t.back, t.scroll]),
              ...(tryResume ? [t.resumeKey] : []),
              ...(!summary && files.length ? [t.filesKey] : []),
              t.historyKey,
              ...(created && !disconnected ? [t.rerunKey] : []),
            ]
          : inFiles
            ? [t.locate, t.openKey, t.select]
            : stream
              ? [
                  t.select,
                  t.details,
                  ...(selected?.executionId ? [t.executionKey] : []),
                  t.search,
                ]
              : [t.scroll];
  const hints = busy
    ? [t.busy]
    : modal
      ? modal === "help"
        ? [t.back, t.scroll, t.close]
        : editing
          ? [t.confirm, t.back]
          : [
              t.noKey,
              t.yesKey,
              ...(modal === "resume"
                ? [t.envKey, ...(plan?.length ? [t.effortKey] : [])]
                : []),
            ]
      : searching
        ? [t.apply, t.back, t.goList]
        : showingOutcome
          ? [...pageHints, ...(side ? [t.tab] : []), t.more]
          : [...pageHints, t.tab, t.back, t.more];
  function contents() {
    if (record) return <RecordDetail nav={nav} input={record} />;
    if (activePanel === "context")
      return <Context state={state} focused={region === "content"} />;
    if (summary || activePanel === "result")
      return (
        <Outcome
          result={outcome}
          summary={summary}
          focused={region === "content"}
        />
      );
    if (inFiles)
      return (
        <>
          <Line fg={color.focus}>{`${t.files}  ${files.length}`}</Line>
          <box flexGrow={1} minHeight={0} overflow="hidden">
            {!files.length && <Line fg={color.muted}>{t.noReceipt}</Line>}
            {files.slice(first, first + page).map((row) => (
              <box
                key={row.path}
                height={1}
                backgroundColor={row === file ? color.surface : color.canvas}
              >
                <Line fg={row === file ? color.focus : color.ink}>
                  {`${(row === file ? "› " : "  ") + (row.change === "created" ? t.written : t.overwritten)}  ${row.path}`}
                </Line>
              </box>
            ))}
          </box>
          {file && (
            <text fg={color.muted} maxHeight={3} wrapMode="char">
              {[file.path, file.description].filter(Boolean).join("\n")}
            </text>
          )}
        </>
      );
    return (
      <>
        {searching ? (
          <Field
            value={query}
            onInput={setQuery}
            onSubmit={() => setSearching(false)}
          />
        ) : (
          <Line fg={region === "content" ? color.focus : color.muted}>
            {(region === "content" ? "› " : "") +
              t[activePanel] +
              "  " +
              timeline.length +
              "  ·  " +
              (historyId === undefined ? t.follow : t.followPaused) +
              "  " +
              filter +
              (query ? `  / ${query}` : "")}
          </Line>
        )}
        <box flexGrow={1} minHeight={0} overflow="hidden">
          {timeline.slice(first, first + page).map((item) => (
            <box
              height={1}
              flexShrink={0}
              key={item.historyId}
              backgroundColor={item === selected ? color.surface : color.canvas}
            >
              <Line fg={item === selected ? color.focus : color.ink}>
                {(item === selected ? "› " : "  ") +
                  "#" +
                  item.historyId +
                  "   " +
                  plain([eventName(item), ...fact(item)].join("  "))}
              </Line>
            </box>
          ))}
          {!timeline.length && <Line fg={color.muted}>{t.noResults}</Line>}
        </box>
        {selected && (
          <Line fg={color.muted}>
            {`${date(selected.at)}  ${selected.executionId ?? selected.runId}`}
          </Line>
        )}
      </>
    );
  }
  return (
    <>
      <box
        height={3}
        flexShrink={0}
        border={["bottom"]}
        borderColor={color.rule}
      >
        <box height={1} flexDirection="row">
          <text
            fg={color.ink}
            flexGrow={1}
            minWidth={0}
            wrapMode="none"
            truncate
          >
            <strong>{title(state)}</strong>
          </text>
          <Line
            fg={
              state.status.kind === "ended" && state.status.reason === "failed"
                ? color.failed
                : questions.length
                  ? color.pending
                  : color.muted
            }
          >
            {status(state)}
          </Line>
        </box>
        <Line fg={color.muted}>
          {state.loom.name +
            "  " +
            state.loom.version +
            "  ·  " +
            (state.entryId ? `${state.entryId}  ` : "") +
            state.entryKind +
            "   " +
            runId}
        </Line>
      </box>
      {disconnected && <Line fg={color.pending}>{`${t.stale}  ${error}`}</Line>}
      {modal ? (
        <scrollbox
          focused={!editing}
          flexGrow={1}
          minHeight={0}
          scrollX={false}
        >
          {modal === "help" ? (
            <text fg={color.ink} wrapMode="char">
              {[
                t.help,
                t.tab,
                t.detailHelp,
                ...controls,
                ...pageHints.filter(
                  (key) => !controls.includes(key) && key !== t.back,
                ),
                ...(stream ? [t.filterHistory, t.followKey] : []),
                t.refresh,
                t.back,
              ].join("\n")}
            </text>
          ) : (
            <>
              <Line fg={color.pending}>
                {modal === "stop"
                  ? t.confirmCancel
                  : modal === "pause"
                    ? t.confirmPause
                    : modal === "abandon"
                      ? t.confirmAbandon
                      : state.workflow?.next
                        ? `${t.confirmResume}  ${state.workflow.next}`
                        : state.phase === "paused"
                          ? t.resumeWorkflow
                          : t.checkInterruption}
              </Line>
              <text fg={color.ink} wrapMode="char">
                {runId +
                  "\n" +
                  (modal === "stop"
                    ? t.cancelNote
                    : modal === "pause"
                      ? t.pauseNote
                      : modal === "abandon"
                        ? t.abandonNote
                        : state.workflow?.next === null
                          ? t.waitRecovery
                          : t.resumeNote)}
              </text>
              {modal === "resume" &&
                (state.workflow?.next || state.phase === "paused") &&
                (!preview.data ? (
                  <Line fg={preview.error ? color.pending : color.muted}>
                    {preview.error ?? t.loading}
                  </Line>
                ) : (
                  !!plan?.length && (
                    <>
                      <Line fg={color.focus}>
                        {[
                          t.effortKey,
                          resumeEffort === undefined
                            ? t.retainEffort
                            : resumeEffort === null
                              ? t.resetEffort
                              : t.runEffort,
                          preview.data.reasoningEffort &&
                            adjustment(preview.data.reasoningEffort),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Line>
                      {warning && (
                        <Line fg={warning.issue ? color.failed : color.pending}>
                          {plain(
                            [warning.step, effortNote(warning)]
                              .filter(Boolean)
                              .join(" · "),
                          )}
                        </Line>
                      )}
                    </>
                  )
                ))}
              {modal === "resume" && (
                <Field
                  focused={editing}
                  label={t.env}
                  value={env}
                  onInput={setEnv}
                  placeholder={t.envHint}
                  onSubmit={() => setEditing(false)}
                />
              )}
            </>
          )}
        </scrollbox>
      ) : (
        <>
          {(!interaction || height >= 23) && (
            <box flexGrow={1} minHeight={1} flexDirection="row">
              <box flexGrow={1} minWidth={0} minHeight={0}>
                {contents()}
              </box>
              {side && (
                <box
                  width="31%"
                  flexShrink={0}
                  marginLeft={1}
                  paddingLeft={1}
                  border={["left"]}
                  borderColor={color.rule}
                >
                  <Context state={state} focused={region === "context"} />
                </box>
              )}
            </box>
          )}
          {notice && (
            <text fg={color.pending} maxHeight={3} wrapMode="char">
              {notice}
            </text>
          )}
          {!showingOutcome && (
            <box
              height={
                interaction
                  ? height < 23
                    ? Math.max(6, height - 5)
                    : Math.min(15, Math.floor(height * 0.53))
                  : 4
              }
              flexShrink={0}
              border={["top"]}
              borderColor={interaction ? color.pending : color.rule}
            >
              {interaction ? (
                question ? (
                  <QuestionForm
                    key={question.questionId}
                    item={question}
                    api={nav.api}
                    drafts={nav.answers}
                    onBack={() => setFocus("content")}
                    onHistory={() => panel("history")}
                    onQuestions={
                      questions.length > 1
                        ? () => setQuestionId(undefined)
                        : undefined
                    }
                    onDone={(message) => {
                      setNotice(message);
                      setFocus("content");
                      refresh();
                    }}
                  />
                ) : (
                  <>
                    <Line fg={color.pending}>
                      {`${t.pending}  ${questions.length}`}
                    </Line>
                    <Menu
                      items={questions.map((q) => ({
                        value: q.questionId,
                        name: q.question.question,
                        description: `${q.questionId}  ${t[q.status]}`,
                      }))}
                      onPick={setQuestionId}
                    />
                    <Footer hints={[t.choose, t.select, t.back]} />
                  </>
                )
              ) : (
                <>
                  <Line
                    fg={region === "interaction" ? color.focus : color.muted}
                  >
                    {(region === "interaction" ? "› " : "") + t.interaction}
                  </Line>
                  <Line>
                    {plain(
                      disconnected
                        ? t.stale
                        : (questions[0]?.question.question ??
                            (state.pause?.type === "upgrade"
                              ? t.upgradePause
                              : state.pause
                                ? t.userPause
                                : undefined) ??
                            (answered ? t.resumeRequired : undefined) ??
                            (state.resumeAbandonedAt
                              ? t.resumeAbandoned
                              : undefined) ??
                            (state.interruption ? t.waitRecovery : undefined) ??
                            outcome?.error?.message ??
                            stepText(state.workflow) ??
                            status(state)),
                    )}
                  </Line>
                  <KeyHints hints={controls} />
                </>
              )}
            </box>
          )}
        </>
      )}
      {(!interaction || modal) && (
        <Footer
          hints={hints}
          navigationEnabled={!searching && !modal && !busy}
        />
      )}
    </>
  );
}
