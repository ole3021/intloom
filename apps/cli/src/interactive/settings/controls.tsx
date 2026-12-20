import type { ModelPurpose, ProviderInfo } from "@intloom/kernel/protocol";
import { useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import { move, plain, slot } from "../session/model.ts";
import { color, Field, Footer, Line, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import type { WorkspaceApi } from "../../operations/workspace.ts";
import type { SettingsData } from "./data.ts";

export interface GuideStart {
  create?: boolean;
  provider?: ProviderInfo;
  requested?: ModelPurpose;
}
export interface Section {
  canGuide: boolean;
  providerView: { focus: string; query: string };
  purpose: ModelPurpose | undefined;
  focusPurpose: (value: ModelPurpose) => void;
  editScope: (global: boolean) => void;
  guide: (start: GuideStart) => void;
  api: WorkspaceApi;
  data: SettingsData;
  busy: boolean;
  perform: (operation: () => Promise<string>) => void;
  toggle: () => void;
  back: () => void;
  refresh: () => void;
}

export interface Option {
  id?: string;
  label: string;
  detail?: string;
  pick: () => void;
}

export function List({
  rows,
  hints,
  onBack,
  shortcut,
  initial = 0,
  reserved = 10,
  onFocus,
  busy = false,
  compact = false,
}: {
  rows: Option[];
  hints: string[];
  onBack: () => void;
  shortcut?: (key: string, index: number) => void;
  initial?: number;
  reserved?: number;
  onFocus?: (index: number) => void;
  busy?: boolean;
  compact?: boolean;
}) {
  const [cursor, setCursor] = useState(initial);
  const { height } = useTerminalDimensions();
  const index = Math.min(cursor, Math.max(rows.length - 1, 0));
  const page = Math.max(1, Math.floor((height - reserved) / (compact ? 1 : 2)));
  const first = slot(index, rows.length, page);
  useSingleKey((key) => {
    if (busy) return;
    const delta = move(key.name, page);
    if (delta && rows.length) {
      const next = Math.max(0, Math.min(rows.length - 1, index + delta));
      setCursor(next);
      onFocus?.(next);
    } else if (key.name === "escape") onBack();
    else if (key.name === "return") rows[index]?.pick();
    else
      shortcut?.(
        ["/", "."].includes(key.sequence) ? key.sequence : key.name,
        index,
      );
  });
  return (
    <>
      <box flexGrow={1} minHeight={1} overflow="hidden">
        {rows.slice(first, first + page).map((row, i) => {
          const selected = i + first === index;
          return (
            <box
              key={row.id ?? row.label}
              flexShrink={0}
              backgroundColor={selected ? color.surface : color.canvas}
            >
              <Line fg={selected ? color.focus : color.ink}>
                {(selected ? "› " : "  ") + plain(row.label)}
              </Line>
              {!compact && (
                <Line fg={color.muted}>{`  ${plain(row.detail ?? "")}`}</Line>
              )}
            </box>
          );
        })}
      </box>
      <Line fg={color.muted}>
        {rows.length > page && `${index + 1}/${rows.length}  `}
        {compact && plain(rows[index]?.detail ?? "")}
      </Line>
      <Footer
        hints={busy ? [t.busy] : [...hints, t.back]}
        navigationEnabled={!busy}
      />
    </>
  );
}

export function TextEdit({
  label,
  initial = "",
  placeholder,
  submit,
  back,
}: {
  label: string;
  initial?: string;
  placeholder: string;
  submit: (value: string) => void;
  back: () => void;
}) {
  const [value, setValue] = useState(initial);
  useSingleKey((key) => {
    if (key.name === "escape") back();
  });
  return (
    <>
      <Field
        label={label}
        value={value}
        placeholder={placeholder}
        onInput={setValue}
        onSubmit={(next) => submit(next.trim())}
      />
      <box flexGrow={1} />
      <Footer navigationEnabled={false} hints={[t.apply, t.cancel]} />
    </>
  );
}

export function Confirm({
  question,
  accept,
  edit,
  back,
  busy = false,
}: {
  question: string;
  accept: () => void;
  edit?: (() => void) | undefined;
  back: () => void;
  busy?: boolean;
}) {
  useSingleKey((key) => {
    if (busy) return;
    if (key.name === "y") accept();
    if (key.name === "e") edit?.();
    if (["return", "escape", "n"].includes(key.name)) back();
  });
  return (
    <>
      <scrollbox flexGrow={1} focused scrollX={false}>
        <text fg={color.pending} wrapMode="char">
          {question}
        </text>
      </scrollbox>
      <Footer
        navigationEnabled={false}
        hints={
          busy
            ? [t.busy]
            : [t.noKey, t.yesKey, ...(edit ? [t.management.effort] : [])]
        }
      />
    </>
  );
}

export function tabKey(key: string) {
  return ["[", "]", "tab", "left", "right"].includes(key);
}
