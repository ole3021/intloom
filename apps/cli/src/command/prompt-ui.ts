import { readdirSync, statSync } from "node:fs";
import { stripVTControlCharacters as plain } from "node:util";
import {
  AutocompletePrompt,
  MultiSelectPrompt,
  SelectPrompt,
  type State,
  TextPrompt,
  wrapTextWithPrefix,
} from "@clack/core";
import {
  type CANCEL_SYMBOL,
  isCancel,
  limitOptions,
  S_BAR,
  S_BAR_END,
  S_BAR_START,
  S_CHECKBOX_INACTIVE,
  S_CHECKBOX_SELECTED,
  S_RADIO_ACTIVE,
  S_RADIO_INACTIVE,
} from "@clack/prompts";
import { InputError } from "../input.ts";
import { CommandInputError, diagnostic } from "./errors.ts";
import { messages as m } from "./messages.ts";
import { PromptCancelled } from "./prompts.ts";
import { paint, statusMark } from "./terminal.ts";

type Option<T> = { label: string; value: T };
type Frame = { state: State; error: string };
const output = process.stderr;
const guide = `${paint("muted", S_BAR)}  `;

function frame(
  message: string,
  { state, error }: Frame,
  summary: string,
  keys: string,
  content: (reserved: number) => string[],
) {
  const symbol = statusMark(
    state === "cancel"
      ? "cancelled"
      : state === "submit"
        ? "done"
        : state === "error"
          ? "invalid"
          : "waiting",
    output,
  );
  const title = wrapTextWithPrefix(
    output,
    plain(message),
    guide,
    `${symbol}  `,
  );
  if (state === "cancel") return `${title}\n${paint("muted", S_BAR_END)}`;
  if (state === "submit") {
    const detail = wrapTextWithPrefix(
      output,
      paint("muted", plain(summary)),
      guide,
    );
    return [title, detail, paint("muted", S_BAR)].filter(Boolean).join("\n");
  }
  const foot = state === "error" ? paint("error", error) : paint("muted", keys);
  return [
    title,
    ...content(title.split("\n").length + 3).map((row) => `${guide}${row}`),
    `${paint("brand", S_BAR_END)}  ${foot}`,
    "",
  ].join("\n");
}

// Separate focus from selection, even when NO_COLOR disables Clack's highlighting.
function menu<T>(
  message: string,
  options: Option<T>[],
  multiple: boolean,
  prompt: Frame & { cursor: number },
  selected: T[],
) {
  const summary = options
    .filter((o) => selected.includes(o.value))
    .map((o) => o.label)
    .join(m.listSep);
  const keys = multiple ? m.multipleKeys : m.oneKeys;
  const on = multiple ? S_CHECKBOX_SELECTED : S_RADIO_ACTIVE;
  const off = multiple ? S_CHECKBOX_INACTIVE : S_RADIO_INACTIVE;
  return frame(message, prompt, summary, keys, (rowPadding) =>
    limitOptions({
      output,
      cursor: prompt.cursor,
      options,
      columnPadding: 3,
      rowPadding,
      style(option, active) {
        const mark = selected.includes(option.value)
          ? paint("brand", on)
          : paint("muted", off);
        const pointer = active ? paint("brand", "›") : " ";
        const label = plain(option.label);
        return `${pointer} ${mark} ${active ? paint("bold", label) : label}`;
      },
    }),
  );
}

// Keep the typed prefix (including ./ and ../) when completing paths. A folder
// ending in / remains a selectable target alongside its children.
function paths(input: string, directory: boolean) {
  const prefix = input.slice(0, input.lastIndexOf("/") + 1);
  const matches: { value: string }[] = [];
  try {
    const entries = readdirSync(prefix || ".", { withFileTypes: true });
    if (input === "." || input === "..") matches.push({ value: `${input}/` });
    if (directory && input && input === prefix) matches.push({ value: input });
    for (const entry of entries) {
      const path = prefix + entry.name;
      if (!path.startsWith(input) || (!input && entry.name.startsWith(".")))
        continue;
      const type = entry.isSymbolicLink()
        ? statSync(path, { throwIfNoEntry: false })
        : entry;
      if (type?.isDirectory()) matches.push({ value: `${path}/` });
      else if (!directory && type?.isFile()) matches.push({ value: path });
    }
    return matches;
  } catch {
    return [];
  }
}

export function prompts(
  command: "run" | "answer" | "kernel upgrade" | "abandon" | "project add",
  signal: AbortSignal,
) {
  output.write(
    `${paint("muted", S_BAR_START)}  ${paint("brand", "Intloom")}  ${paint("muted", "/")}  ${command}\n${paint("muted", S_BAR)}\n`,
  );
  const io = { output, signal };
  async function receive<T>(
    answer: Promise<T | typeof CANCEL_SYMBOL | undefined>,
  ) {
    const value = await answer;
    signal.throwIfAborted();
    if (isCancel(value) || value === undefined) throw new PromptCancelled();
    return value;
  }
  return {
    async text<T>(
      message: string,
      placeholder: string,
      parse: (raw: string) => T,
    ) {
      // Clack only submits a validated value. Keep the decoded input for the caller.
      let parsed!: T;
      await receive(
        new TextPrompt({
          ...io,
          validate(value) {
            try {
              parsed = parse(value ?? "");
            } catch (error) {
              if (
                error instanceof InputError ||
                error instanceof CommandInputError
              )
                return plain(diagnostic(error, false));
              throw error;
            }
          },
          render() {
            return frame(message, this, this.value ?? "", m.textKeys, () => [
              this.userInput
                ? this.userInputWithCursor
                : paint("muted", placeholder),
            ]);
          },
        }).prompt(),
      );
      return parsed;
    },
    async path(message: string, directory: boolean) {
      const value = await receive(
        new AutocompletePrompt<{ value: string }>({
          ...io,
          completeOnTab: true,
          options() {
            return paths(this.userInput, directory);
          },
          validate(selected) {
            if (typeof selected !== "string")
              return directory ? m.readableDir : m.readableFile;
            if (!directory && selected.endsWith("/")) return m.openDirectory;
          },
          render() {
            return frame(
              message,
              this,
              this.selectedValues[0] ?? "",
              m.pathKeys,
              (reserved) => [
                this.userInput ||
                  paint("muted", directory ? m.typeDir : m.typeFile),
                ...(this.filteredOptions.length
                  ? limitOptions({
                      output,
                      options: this.filteredOptions,
                      cursor: this.cursor,
                      maxItems: 5,
                      columnPadding: 3,
                      rowPadding: reserved + 1,
                      style: (item, active) =>
                        active
                          ? paint("brand", `› ${plain(item.value)}`)
                          : `  ${plain(item.value)}`,
                    })
                  : [paint("muted", m.noMatches)]),
              ],
            );
          },
        }).prompt(),
      );
      return String(value);
    },
    one<T>(message: string, options: Option<T>[]) {
      return receive(
        new SelectPrompt({
          ...io,
          options,
          render() {
            return menu(message, options, false, this, [this.value]);
          },
        }).prompt(),
      );
    },
    many<T>(
      message: string,
      options: Option<T>[],
      exclusive: (value: T) => boolean,
    ) {
      return receive(
        new MultiSelectPrompt({
          ...io,
          options,
          validate(values) {
            if (!values?.length) return m.pickOne;
            if (values.length > 1 && values.some(exclusive)) return m.deferOnly;
          },
          render() {
            return menu(message, options, true, this, this.value ?? []);
          },
        }).prompt(),
      );
    },
  };
}
