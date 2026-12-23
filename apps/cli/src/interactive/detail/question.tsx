import { useRef, useState } from "react";
import type { ScrollBoxRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import {
  color,
  Field,
  Footer,
  Line,
  useSingleKey,
  type MenuItem,
} from "../ui/chrome.tsx";
import type { Question } from "@intloom/kernel";
import type { AskSubmission } from "@intloom/loom-sdk/framework";
import type { WorkspaceApi } from "../../operations/workspace.ts";
import { describeError } from "../../i18n/common.ts";
import { choiceAnswer } from "../../operations/questions.ts";
import { t } from "../ui/messages.ts";
import { plain } from "../session/model.ts";

export async function submitAnswer(
  api: WorkspaceApi,
  item: Question,
  answer: AskSubmission,
) {
  const fresh = await api.question(item.questionId);
  if (
    fresh.status !== "found" ||
    (fresh.question.status !== "pending" &&
      fresh.question.status !== "deferred")
  )
    return t.closed;
  const result = await api.answer(item.questionId, answer);
  if (result.status === "accepted")
    return result.resumeRequired ? t.resumeRequired : t.accepted;
  if (result.question.status === "deferred" && answer.status === "deferred")
    return t.deferred;
  throw new Error(
    result.question.issues
      .map((issue) => [issue.path.join("."), issue.message].join(" "))
      .join("\n") || t.invalid,
  );
}

export interface QuestionDraft {
  editing: "text" | "custom" | null;
  draft: string;
  checked: readonly string[];
  custom: readonly string[];
  issue: string;
  selectedIndex: number;
}

export function createQuestionDraft(item: Question): QuestionDraft {
  const checked: string[] = [];
  const custom: string[] = [];
  for (const choice of Array.isArray(item.draft) ? item.draft : [item.draft]) {
    if (choice && typeof choice === "object" && !Array.isArray(choice)) {
      if (choice.kind === "option" && typeof choice.value === "string")
        checked.push(choice.value);
      if (choice.kind === "custom" && typeof choice.text === "string")
        custom.push(choice.text);
    }
  }
  return {
    editing: item.question.mode === "text" ? "text" : null,
    draft: typeof item.draft === "string" ? item.draft : "",
    checked,
    custom,
    issue: item.issues
      .map((issue) => `${issue.path.join(".")} ${issue.message}`)
      .join("\n"),
    selectedIndex: 0,
  };
}

export function QuestionForm({
  item,
  api,
  drafts,
  onDone,
  onBack,
  onHistory,
  onQuestions,
}: {
  item: Question;
  api: WorkspaceApi;
  drafts: Map<string, QuestionDraft>;
  onDone: (message: string) => void;
  onBack: () => void;
  onHistory: () => void;
  onQuestions?: (() => void) | undefined;
}) {
  const { question, questionId } = item;
  const [state, setState] = useState(
    () => drafts.get(questionId) ?? createQuestionDraft(item),
  );
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const { editing, draft, checked, custom, issue } = state;
  function patch(changes: Partial<QuestionDraft>) {
    const next = { ...state, ...changes };
    drafts.set(questionId, next);
    setState(next);
  }
  const promptScroll = useRef<ScrollBoxRenderable>(null);
  const { height } = useTerminalDimensions();
  const choices = "options" in question ? question.options : [];
  async function send(reply: AskSubmission) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const receipt = await submitAnswer(api, item, reply);
      if (reply.status !== "deferred") drafts.delete(questionId);
      onDone(receipt);
    } catch (error) {
      patch({ issue: describeError(error) });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  useSingleKey((key) => {
    if (busy) return;
    if (editing && (key.name === "escape" || key.name === "tab")) {
      key.preventDefault();
      patch({ editing: null });
    } else if (key.name === "escape") {
      key.preventDefault();
      onBack();
    } else if (
      !editing &&
      (key.name === "tab" ||
        key.name === "h" ||
        key.name === "[" ||
        key.name === "]")
    ) {
      key.preventDefault();
      onHistory();
    } else if (key.name === "pageup" || key.name === "pagedown") {
      key.preventDefault();
      promptScroll.current?.scrollBy(key.name === "pageup" ? -3 : 3);
    }
  });
  const focused = !busy;
  const items: MenuItem[] = [];
  if (question.mode === "confirm")
    items.push(
      { name: t.yes, value: "yes", description: "" },
      { name: t.no, value: "no", description: "" },
    );
  if (question.mode === "text")
    items.push({ name: t.write, value: "text", description: "" });
  if (question.mode === "single" || question.mode === "multiple") {
    for (const choice of choices)
      items.push({
        name: `${question.mode === "multiple" ? (checked.includes(choice.value) ? "[✓] " : "[ ] ") : ""}${plain(choice.label)}`,
        value: `option:${choice.value}`,
        description: "",
      });
    if (question.mode === "multiple") {
      for (const text of custom)
        items.push({
          name: `[✓] ${text} · ${t.custom}`,
          value: `remove:${text}`,
          description: "",
        });
      items.push({
        name: `${t.submitSelected} ${checked.length + custom.length}`,
        value: "submit",
        description: "",
      });
    }
    if ("allowCustom" in question && question.allowCustom)
      items.push({ name: t.other, value: "custom", description: "" });
  }
  if (question.allowDefer)
    items.push({ name: t.later, value: "defer", description: "" });
  if (question.allowSkip)
    items.push({ name: t.skip, value: "skip", description: "" });
  items.push({ name: t.historyKeep, value: "history", description: "" });
  if (onQuestions)
    items.push({ name: t.otherKeep, value: "questions", description: "" });
  function pick(value: string) {
    if (value === "history") return onHistory?.();
    if (value === "questions") return onQuestions?.();
    patch({ issue: "" });
    if (value === "defer" || value === "skip")
      return send({ status: value === "defer" ? "deferred" : "skipped" });
    if (value === "custom" || value === "text")
      return patch({ editing: value });
    if (value === "submit")
      return send(choiceAnswer(question, checked, custom));
    if (value.startsWith("remove:"))
      return patch({
        custom: custom.filter((text) => text !== value.slice(7)),
      });
    if (value === "yes" || value === "no")
      return send({ status: "answered", value: value === "yes" });
    const option = value.slice("option:".length);
    if (question.mode === "single")
      return send(choiceAnswer(question, [option], []));
    patch({
      checked: checked.includes(option)
        ? checked.filter((item) => item !== option)
        : [...checked, option],
    });
  }
  function submitText(value: string) {
    if (editing !== "custom") return send({ status: "answered", value });
    if (question.mode === "single")
      return send(choiceAnswer(question, [], [value]));
    const text = value.trim();
    if (!text || custom.includes(text)) return patch({ issue: t.dup });
    patch({ custom: [...custom, text], draft: "", issue: "", editing: null });
  }
  return (
    <>
      <Line
        fg={color.pending}
      >{`${item.status === "deferred" ? t.deferred : t.pending}   ${questionId}`}</Line>
      <scrollbox
        ref={promptScroll}
        height={Math.max(2, Math.min(6, Math.floor(height / 5)))}
        flexShrink={0}
        scrollX={false}
        marginBottom={1}
        focused={false}
      >
        <text fg={color.ink} wrapMode="char">
          {[item.step, question.question, question.context]
            .filter(Boolean)
            .join("\n")}
        </text>
      </scrollbox>
      {editing ? (
        <box flexGrow={1} minHeight={0}>
          <Field
            label={editing === "text" ? t.answer : t.otherAnswer}
            value={draft}
            onInput={(draft) => patch({ draft })}
            onSubmit={submitText}
            focused={focused}
          />
        </box>
      ) : (
        <select
          focused={focused}
          flexGrow={1}
          minHeight={1}
          showSelectionIndicator
          showDescription={false}
          options={items}
          selectedIndex={state.selectedIndex}
          focusedBackgroundColor={color.canvas}
          focusedTextColor={color.ink}
          selectedBackgroundColor={focused ? color.surface : color.canvas}
          selectedTextColor={focused ? color.focus : color.ink}
          keyBindings={[
            { name: "j", action: "move-down" },
            { name: "k", action: "move-up" },
          ]}
          onChange={(selectedIndex) => patch({ selectedIndex })}
          onSelect={(index) => {
            const item = items[index];
            if (item) pick(item.value);
          }}
        />
      )}
      {issue && (
        <text fg={color.failed} wrapMode="char">
          {issue}
        </text>
      )}
      <Footer
        hints={
          busy
            ? [t.busy]
            : editing
              ? [
                  editing === "custom" && question.mode === "multiple"
                    ? t.add
                    : t.submit,
                  t.keep,
                  t.answerOptions,
                ]
              : [
                  question.mode === "multiple" ? t.toggle : t.confirm,
                  t.select,
                  t.back,
                ]
        }
        navigationEnabled={!editing && !busy}
      />
    </>
  );
}
