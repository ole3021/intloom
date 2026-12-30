import { useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import { describeError } from "../../i18n/common.ts";
import { entryLabel } from "../../operations/entries.ts";
import type { Loaded } from "../../operations/workspace.ts";
import { loadTarget, type Navigation } from "../navigation.ts";
import { move, plain, slot } from "../session/model.ts";
import { color, Footer, Heading, Line, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";

export function Entries({ nav, loaded }: { nav: Navigation; loaded: Loaded }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { height } = useTerminalDimensions();
  const items = loaded.entries ?? [];
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      items.findIndex((item) => item.entryId === loaded.defaultEntry),
    ),
  );
  const page = Math.max(1, Math.floor((height - 9) / 2));
  const first = slot(index, items.length, page);
  useSingleKey((key) => {
    if (busy) return;
    const offset = move(key.name, page);
    if (offset)
      setIndex(Math.max(0, Math.min(items.length - 1, index + offset)));
    if (key.name === "escape") nav.back();
    if (key.name === "return" && items[index]) {
      key.preventDefault();
      void select(items[index].entryId);
    }
  });
  async function select(entryId: string) {
    setBusy(true);
    setError("");
    try {
      nav.setup(await loadTarget(nav.api, { loom: loaded.loom, entryId }));
    } catch (cause) {
      setError(describeError(cause, nav.api.dataDir));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title={`${plain(loaded.name)}  ·  ${t.entries}`}
        note={`${loaded.loom.name}@${loaded.loom.version}`}
      />
      <box flexGrow={1} minHeight={0} overflow="hidden">
        {items.slice(first, first + page).map((item, i) => {
          const active = first + i === index;
          const hint =
            item.description ??
            item.input.display?.description ??
            item.input.display?.label ??
            "";
          return (
            <box
              key={item.entryId}
              height={2}
              flexShrink={0}
              backgroundColor={active ? color.surface : color.canvas}
            >
              <Line fg={active ? color.focus : color.ink}>
                {`${active ? "› " : "  "}${plain(entryLabel(item, loaded.defaultEntry))}  ·  ${item.entryKind}`}
              </Line>
              <Line fg={color.muted}>{`  ${plain(hint)}`}</Line>
            </box>
          );
        })}
      </box>
      {error && <Line fg={color.failed}>{error}</Line>}
      <Footer
        hints={busy ? [t.busy] : [t.choose, t.select, t.back]}
        navigationEnabled={!busy}
      />
    </>
  );
}
