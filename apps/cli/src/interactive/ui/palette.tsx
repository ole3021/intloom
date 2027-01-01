import { isUuid } from "../../route.ts";
import { useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import { describeError } from "../../i18n/common.ts";
import { loomTitle } from "../../operations/entries.ts";
import { color, Field, Footer, Line, useSingleKey } from "./chrome.tsx";
import { loomLabel, loomDescription } from "../explorer/explorer.tsx";
import { t } from "./messages.ts";
import { plain, slot, title } from "../session/model.ts";
import type { Navigation } from "../navigation.ts";
import { useRead } from "../read.ts";

type Action = { id: string; label: string; hint: string; run: () => void };
export function Palette({
  nav,
  onBack,
}: {
  nav: Navigation;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { height, width } = useTerminalDimensions();
  const { api, projectDir } = nav;
  const text = query.trim().toLowerCase();
  const exact = isUuid(text);
  const commands = text.startsWith("/");
  const looms = useRead(
    "looms",
    commands || exact ? undefined : () => api.listLooms(projectDir),
  );
  const runs = useRead(
    text,
    text && !commands && !exact
      ? (signal) => api.listRuns(text, signal)
      : undefined,
    0,
    180,
  );
  const rows: Action[] = [];
  if (exact) {
    rows.push({
      id: text,
      label: text,
      hint: t.searchHint,
      async run() {
        setBusy(true);
        try {
          const result = await api.question(text);
          if (result.status === "found") {
            const { question, runId } = result;
            const source =
              question.status === "pending" || question.status === "deferred"
                ? "question"
                : "receipt";
            nav.detail(runId, {
              source,
              questionId: text,
              excerpt: question.question.question,
            });
          } else nav.detail(text);
        } catch (cause) {
          setError(describeError(cause));
        } finally {
          setBusy(false);
        }
      },
    });
  }
  function add(item: Action) {
    if ([item.id, item.label, item.hint].join(" ").toLowerCase().includes(text))
      rows.push(item);
  }
  for (const [page, command, hint] of [
    ["looms", "/new", t.loomPrompt],
    ["settings", "/models", t.settingsHint],
    ["inbox", "/questions", t.commandQuestions],
    ["runs", "/runs", t.review],
    ["service", "", "Kernel"],
    ["versions", "", t.packages.hint],
  ] as const) {
    const action = {
      id: page === "looms" ? `looms ${t.newAlias}` : page,
      label: command ? `${t[page]}  ${command}` : t[page],
      hint,
      run: () => nav.go(page),
    };
    if (commands) {
      if (
        command.startsWith(text) ||
        (page === "inbox" && "/inbox".startsWith(text))
      )
        rows.push(action);
    } else add(action);
  }
  if (!commands)
    for (const draft of nav.drafts.values())
      add({
        id: `draft ${draft.id}`,
        label: `${t.draft}  ${loomTitle(draft.loaded)}`,
        hint: draft.source ?? draft.loaded.loom.name,
        run: () => nav.resumeDraft(draft),
      });
  for (const item of looms.data ?? []) {
    if (item.status === "unavailable") continue;
    add({
      id: item.packageName,
      label: loomLabel(item),
      hint: loomDescription(item),
      async run() {
        setBusy(true);
        try {
          nav.setup(
            await api.resolveLoom({
              name: item.packageName,
              ...(projectDir && { projectDir }),
            }),
          );
        } catch (cause) {
          setError(describeError(cause));
        } finally {
          setBusy(false);
        }
      },
    });
  }
  for (const row of runs.data?.entries ?? []) {
    const hit = row.hits?.[0];
    const action = {
      id: row.runId,
      label: title(row),
      hint: hit?.excerpt ?? row.runId,
      run: () => nav.detail(row.runId, hit),
    };
    rows.push(action);
  }
  const selected = Math.max(0, Math.min(index, rows.length - 1));
  const message = error || runs.error || looms.error;
  const page = Math.max(1, Math.floor((height - (message ? 8 : 7)) / 2));
  const first = slot(selected, rows.length, page);
  useSingleKey((key) => {
    if (busy) return;
    if (key.name === "escape") {
      key.preventDefault();
      onBack();
    }
    const delta =
      key.name === "up"
        ? -1
        : key.name === "down"
          ? 1
          : key.name === "pageup"
            ? -page
            : key.name === "pagedown"
              ? page
              : 0;
    if (delta) {
      key.preventDefault();
      setIndex(Math.max(0, Math.min(rows.length - 1, selected + delta)));
    }
  });
  return (
    <>
      <Field
        label={
          (width < 54 ? t.workspace : t.palette) +
          "  " +
          (rows.length ? selected + 1 : 0) +
          " / " +
          rows.length
        }
        value={query}
        focused={!busy}
        placeholder={t.paletteHint}
        onInput={(value) => {
          setQuery(value);
          setError("");
          setIndex(0);
        }}
        onSubmit={() => rows[selected]?.run()}
      />
      <box flexGrow={1} minHeight={0} marginTop={1} overflow="hidden">
        {rows.slice(first, first + page).map((row, i) => {
          const active = first + i === selected;
          return (
            <box
              key={row.id}
              height={2}
              flexShrink={0}
              backgroundColor={active ? color.surface : color.canvas}
            >
              <Line fg={active ? color.focus : color.ink}>
                {(active ? "› " : "  ") + plain(row.label)}
              </Line>
              <Line fg={color.muted}>{`  ${plain(row.hint)}`}</Line>
            </box>
          );
        })}
        {!rows.length && !message && (
          <Line>
            {!commands && !runs.data && text ? t.loading : t.noResults}
          </Line>
        )}
      </box>
      {message && <Line fg={color.failed}>{message}</Line>}
      <Footer navigationEnabled={false} hints={[t.choose, t.select, t.back]} />
    </>
  );
}
