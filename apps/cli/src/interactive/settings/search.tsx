import { useTerminalDimensions } from "@opentui/react";
import { plain } from "../session/model.ts";
import { color, Field, Footer, Line, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import type { Option } from "./controls.tsx";

export function SearchResults({
  label,
  summary,
  value,
  rows,
  onInput,
  onSubmit,
  back,
}: {
  label: string;
  summary: string;
  value: string;
  rows: Option[];
  onInput: (value: string) => void;
  onSubmit: (value: string) => void;
  back: () => void;
}) {
  const { height } = useTerminalDimensions();
  useSingleKey((key) => {
    if (key.name === "escape") back();
  });
  return (
    <>
      <Field
        label={label}
        value={value}
        onInput={onInput}
        onSubmit={(text) => onSubmit(text.trim())}
      />
      <Line fg={color.muted}>{summary}</Line>
      <box flexGrow={1} overflow="hidden">
        {rows.slice(0, Math.max(1, height - 10)).map((row) => (
          <Line key={row.id ?? row.label}>{plain(row.label)}</Line>
        ))}
      </box>
      <Footer navigationEnabled={false} hints={[t.apply, t.cancel]} />
    </>
  );
}
