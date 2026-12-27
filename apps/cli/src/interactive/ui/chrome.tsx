import { createContext, useContext, type ReactNode } from "react";
import { RGBA, type ColorInput, type KeyEvent } from "@opentui/core";
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { t } from "./messages.ts";

const ink = RGBA.defaultForeground();
const canvas = RGBA.defaultBackground();
export const color = process.env.NO_COLOR
  ? {
      canvas,
      surface: canvas,
      ink,
      muted: ink,
      rule: ink,
      focus: ink,
      pending: ink,
      failed: ink,
    }
  : {
      canvas: "#0F0F0F",
      surface: "#282828",
      ink: "#ECEDE9",
      muted: "#AAAFA9",
      rule: "#515650",
      focus: "#1ED63B",
      pending: "#E1BC79",
      failed: "#EEA59C",
    };

export function Line({
  children,
  fg = color.ink,
}: {
  children: ReactNode;
  fg?: ColorInput;
}) {
  return (
    <text
      height={1}
      flexShrink={0}
      minWidth={0}
      fg={fg}
      wrapMode="none"
      truncate
    >
      {children}
    </text>
  );
}

export function Heading({ title, note }: { title: string; note?: string }) {
  return (
    <box flexShrink={0} marginBottom={1}>
      <Line>
        <strong>{title}</strong>
      </Line>
      {note && (
        <text fg={color.muted} wrapMode="char">
          {note}
        </text>
      )}
    </box>
  );
}

export interface MenuItem {
  name: string;
  description: string;
  value: string;
}
export function Menu({
  items,
  onPick,
  descriptions = true,
  selectedIndex,
}: {
  items: readonly MenuItem[];
  onPick: (value: string) => void;
  descriptions?: boolean;
  selectedIndex?: number;
}) {
  return (
    <select
      focused
      flexGrow={1}
      minHeight={1}
      showSelectionIndicator
      showDescription={descriptions}
      options={[...items]}
      {...(selectedIndex !== undefined && { selectedIndex })}
      focusedBackgroundColor={color.canvas}
      focusedTextColor={color.ink}
      selectedBackgroundColor={color.surface}
      selectedTextColor={color.focus}
      descriptionColor={color.muted}
      selectedDescriptionColor={color.ink}
      keyBindings={[
        { name: "j", action: "move-down" },
        { name: "k", action: "move-up" },
      ]}
      onSelect={(index) => {
        const item = items[index];
        if (item) onPick(item.value);
      }}
    />
  );
}

export function Field({
  label,
  value,
  onInput,
  onSubmit,
  focused = true,
  placeholder,
}: {
  label?: string;
  value: string;
  onInput: (value: string) => void;
  onSubmit?: (value: string) => void;
  focused?: boolean;
  placeholder?: string;
}) {
  return (
    <box flexShrink={0}>
      {label && (
        <Line
          fg={focused ? color.focus : color.muted}
        >{`${focused ? "› " : "  "}${label}`}</Line>
      )}
      <input
        focused={focused}
        value={value}
        onInput={onInput}
        onSubmit={(value) => onSubmit?.(value)}
        placeholder={placeholder ?? ""}
        focusedBackgroundColor={color.surface}
        backgroundColor={color.canvas}
        textColor={color.ink}
        focusedTextColor={color.ink}
        cursorColor={color.focus}
        placeholderColor={color.muted}
      />
    </box>
  );
}

export function useSingleKey(handle: (key: KeyEvent) => void) {
  useKeyboard((key) => {
    if (key.ctrl || key.meta || key.shift || key.super || key.defaultPrevented)
      return;
    handle(key);
  });
}

export const OpenPalette = createContext<(() => void) | null>(null);

export function KeyHints({
  hints,
  gap = 2,
}: {
  hints: readonly string[];
  gap?: number;
}) {
  return (
    <box
      height={1}
      flexBasis={0}
      flexGrow={1}
      minWidth={0}
      flexDirection="row"
      flexWrap="wrap"
      columnGap={gap}
      overflow="hidden"
      alignContent="flex-start"
    >
      {hints.map((hint, index) => (
        <text
          key={hint}
          height={1}
          flexShrink={0}
          wrapMode="none"
          fg={index === 0 ? color.ink : color.muted}
        >
          {hint}
        </text>
      ))}
    </box>
  );
}

export function Footer({
  hints,
  navigationEnabled = true,
}: {
  hints: readonly string[];
  navigationEnabled?: boolean;
}) {
  const { width } = useTerminalDimensions();
  const open = useContext(OpenPalette);
  const navigation = navigationEnabled && open;
  useSingleKey((key) => {
    if (!navigation || key.name !== "space") return;
    key.preventDefault();
    key.stopPropagation();
    navigation();
  });
  const compact = width < 54;
  const gap = width < 88 ? 1 : 2;
  return (
    <box
      width="100%"
      height={2}
      flexShrink={0}
      border={["top"]}
      borderColor={color.rule}
      flexDirection="row"
      columnGap={gap}
    >
      <KeyHints hints={hints.filter((hint) => hint !== t.more)} gap={gap} />
      {hints.includes(t.more) && <Line fg={color.muted}>{t.more}</Line>}
      <text height={1} flexShrink={0} wrapMode="none" fg={color.muted}>
        <span fg={color.rule}>│ </span>
        {navigation && (
          <span fg={color.focus}>
            {compact ? "Space " : `Space ${t.workspace}  `}
          </span>
        )}
        {compact ? "Ctrl-C" : `Ctrl-C ${t.exit}`}
      </text>
    </box>
  );
}
