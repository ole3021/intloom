import { eventName, fact } from "../detail/run.ts";
import { useRead } from "../read.ts";
import { useRef, useState } from "react";
import type { ScrollBoxRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import { describeError } from "../../i18n/common.ts";
import { choiceAnswer } from "../../operations/questions.ts";
import type { Row } from "../../operations/workspace.ts";
import { color, Footer, Line, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { matchingQuestions, plain, slot, title } from "./model.ts";
import type { Navigation } from "../navigation.ts";
import { submitAnswer } from "../detail/question.tsx";

export function Inbox({
  rows,
  initial,
  nav,
  error,
  loading,
  refresh,
  onBack,
}: {
  rows: Row[];
  initial: string | undefined;
  nav: Navigation;
  error: string | undefined;
  loading: boolean;
  refresh: () => void;
  onBack: () => void;
}) {
  const { height } = useTerminalDimensions();
  const questions = rows.flatMap((row) =>
    matchingQuestions(row).map((item) => ({ row, item, id: item.questionId })),
  );
  const [id, setId] = useState(initial);
  const [selection, setSelection] = useState<{ id: string; index: number }>();
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ id: string; message: string }>();
  const [issue, setIssue] = useState("");
  const [help, setHelp] = useState(false);
  const [history, setHistory] = useState(false);
  const lock = useRef(false);
  const answers = useRef<ScrollBoxRenderable>(null);
  const index = Math.max(
    0,
    questions.findIndex((item) => item.id === id),
  );
  const current = questions[index];
  const question = current?.item.question;
  const recent = useRead(
    current?.row.runId ?? "",
    history && current
      ? async (signal) => {
          for await (const view of nav.api.watch(current.row.runId, signal))
            return view.history.slice(-5);
          return [];
        }
      : undefined,
  );
  const options =
    question?.mode === "single"
      ? question.options
      : question?.mode === "confirm"
        ? [
            { label: t.yes, value: "yes" },
            { label: t.no, value: "no" },
          ]
        : [];
  const picked =
    selection && selection.id === current?.id ? selection.index : undefined;
  const next = questions.find(
    (item) => item.id !== receipt?.id && item.item.status !== "deferred",
  );
  const page = Math.max(1, Math.floor((height - 12) / 2));
  const start = slot(index, questions.length, page);
  async function send(answer: AskSubmission) {
    if (!current || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const message = await submitAnswer(nav.api, current.item, answer);
      setReceipt({ id: current.id, message });
      if (answer.status !== "deferred") nav.answers.delete(current.id);
      setIssue("");
    } catch (cause) {
      setIssue(describeError(cause));
    } finally {
      lock.current = false;
      setBusy(false);
      refresh();
    }
  }
  function select(id: string) {
    setReceipt(undefined);
    setId(id);
    setSelection(undefined);
    setIssue("");
  }
  useSingleKey((key) => {
    if (busy) return;
    const name = key.name;
    if (help) {
      if (name === "escape" || key.sequence === ".") setHelp(false);
      return;
    }
    if (name === "escape") {
      if (history) {
        setHistory(false);
        return;
      }
      onBack();
      return;
    }
    if (receipt) {
      if (name === "n" && next) select(next.id);
      return;
    }
    if (!current || !question) return;
    if (name === "h") {
      setHistory(!history);
      return;
    }
    if (history && name !== "v") return;
    if (name === "pageup" || name === "pagedown") {
      key.preventDefault();
      answers.current?.scrollBy(name === "pageup" ? -1 : 1);
      return;
    }
    if (name === "up" || name === "down") {
      const row = questions[index + (name === "down" ? 1 : -1)];
      if (row) select(row.id);
    }
    if (name === "v" || (name === "return" && (!options.length || error))) {
      nav.detail(current.row.runId, {
        source: "question",
        questionId: current.id,
        excerpt: question.question,
      });
      return;
    }
    if (key.sequence === ".") setHelp(true);
    if (error) return;
    if (name === "d" && question.allowDefer) void send({ status: "deferred" });
    if (options.length && (name === "right" || name === "left")) {
      setSelection({
        id: current.id,
        index:
          ((picked ?? (name === "right" ? -1 : 0)) +
            (name === "right" ? 1 : -1) +
            options.length) %
          options.length,
      });
      setIssue("");
    }
    if (name === "return") {
      const option = picked === undefined ? undefined : options[picked];
      if (!option) {
        setIssue(t.pickFirst);
        return;
      }
      void send(
        question.mode === "confirm"
          ? { status: "answered", value: option.value === "yes" }
          : choiceAnswer(question, [option.value], []),
      );
    }
  });
  const hints = [
    t.select,
    ...(options.length && !error
      ? [t.pick, t.submit, t.scrollAnswers]
      : [t.details]),
    ...(question?.allowDefer ? [t.defer] : []),
    t.view,
    t.historyKey,
    t.back,
  ];
  if (history)
    return (
      <>
        <box flexGrow={1}>
          <Line fg={color.focus}>{t.history}</Line>
          {recent.data ? (
            recent.data.map((item) => (
              <Line key={item.historyId}>
                {[eventName(item), ...fact(item)].join("  ")}
              </Line>
            ))
          ) : (
            <Line>{recent.error ?? t.loading}</Line>
          )}
        </box>
        <Footer hints={[t.view, t.back]} />
      </>
    );
  if (help)
    return (
      <>
        <box flexGrow={1}>
          <Line fg={color.focus}>{t.inbox}</Line>
          <text fg={color.ink}>{hints.join("\n")}</text>
        </box>
        <Footer navigationEnabled={false} hints={[t.back, t.close]} />
      </>
    );
  if (receipt)
    return (
      <>
        <box flexGrow={1} gap={1}>
          <Line fg={color.focus}>{`${receipt.message}   ${receipt.id}`}</Line>
          {next && (
            <>
              <Line fg={color.muted}>{`${t.next}  ${title(next.row)}`}</Line>
              <Line>{next.item.question.question}</Line>
            </>
          )}
        </box>
        <Footer hints={[...(next ? [t.next] : []), t.back]} />
      </>
    );
  return (
    <>
      {error && <Line fg={color.failed}>{`${t.stale} · ${error}`}</Line>}
      <Line fg={color.muted}>
        {loading
          ? t.loading
          : questions.length
            ? t.inbox +
              "  " +
              questions.length +
              " " +
              t.questions +
              "  ·  " +
              new Set(questions.map((q) => q.row.runId)).size +
              " Run"
            : error
              ? ""
              : t.noQuestions}
      </Line>
      <box flexGrow={1} minHeight={1} overflow="hidden">
        {questions.slice(start, start + page).map((q) => (
          <box
            height={2}
            flexShrink={0}
            key={q.id}
            backgroundColor={q === current ? color.surface : color.canvas}
          >
            <Line fg={q === current ? color.focus : color.muted}>
              {(q === current ? "› " : "  ") +
                title(q.row) +
                "   " +
                q.id +
                (q.item.status === "deferred" ? ` · ${t.deferred}` : "")}
            </Line>
            <Line>{`  ${[q.item.step, q.item.question.question].filter(Boolean).join("  ")}`}</Line>
          </box>
        ))}
      </box>
      {question && (
        <box
          height={6}
          flexShrink={0}
          border={["top"]}
          borderColor={color.rule}
        >
          <text fg={color.ink} wrapMode="char" maxHeight={3}>
            {[question.question, question.context].filter(Boolean).join("\n")}
          </text>
          {issue && <Line fg={color.failed}>{issue}</Line>}
          {options.length > 0 && (
            <scrollbox
              key={`${current?.id}:${picked}`}
              ref={answers}
              flexGrow={1}
              minHeight={1}
              scrollX={false}
              focused={false}
            >
              <text
                fg={picked === undefined ? color.muted : color.focus}
                wrapMode="char"
              >
                {picked === undefined
                  ? options.map((option) => plain(option.label)).join("   ")
                  : `${picked + 1}/${options.length}  ${plain(options[picked]?.label ?? "")}`}
              </text>
            </scrollbox>
          )}
        </box>
      )}
      <Footer
        navigationEnabled={!busy}
        hints={busy ? [t.busy] : question ? [...hints, t.more] : [t.back]}
      />
    </>
  );
}
