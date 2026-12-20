import { stripVTControlCharacters as plain } from "node:util";
import { messages as m } from "./messages.ts";

type Tone = "brand" | "bold" | "muted" | "warn" | "error";
const marks = {
  info: ["▱", "brand"],
  done: ["▰", "brand"],
  waiting: ["▱", "warn"],
  cancelled: ["▰"],
  invalid: ["▱", "error"],
  failed: ["▰", "error"],
} as const;
export type Mark = keyof typeof marks;
export type Line =
  | string
  | { label: string; command: string }
  | { mark: Mark; text: string };
export type Message = string | readonly Line[];

export function action(label: string, command: string) {
  return { label, command };
}

function styled(stream: NodeJS.WriteStream) {
  return stream.isTTY && process.env.TERM !== "dumb";
}

export function paint(
  tone: Tone,
  value: string,
  stream: NodeJS.WriteStream = process.stderr,
) {
  if (!styled(stream) || process.env.NO_COLOR !== undefined || !value)
    return value;
  const depth = stream.getColorDepth();
  if (depth < 4) return value;
  const rgb = depth >= 24;
  const ansi = {
    brand: rgb ? "38;2;30;214;59" : "32",
    bold: "1",
    muted: "2",
    warn: rgb ? "38;2;228;197;101" : "33",
    error: rgb ? "38;2;249;128;120" : "31",
  };
  return `\x1b[${ansi[tone]}m${value}\x1b[0m`;
}

export function statusMark(mark: Mark, stream: NodeJS.WriteStream) {
  const [symbol, tone] = marks[mark];
  return tone ? paint(tone, symbol, stream) : symbol;
}

export function writeText(
  message: Message,
  code = 0,
  mark: Mark = code === 3 ? "waiting" : code ? "failed" : "info",
) {
  const stream = code ? process.stderr : process.stdout;
  const rows = typeof message === "string" ? [message] : message;
  const tty = styled(stream);
  let suggestInstall =
    process.env.npm_command === "exec" &&
    process.env.npm_lifecycle_event === "npx" &&
    !process.env.INTLOOM_CLI_NAME;
  // Only CLI-authored actions get command emphasis. Never parse a Loom's text for styling.
  const lines = rows.flatMap((row): { text: string; mark?: Mark }[] => {
    if (typeof row === "string")
      return plain(row)
        .split("\n")
        .map((text) => ({ text }));
    if ("mark" in row) return [{ text: plain(row.text), mark: row.mark }];
    const line = {
      text: `${paint("brand", row.label, stream)}  ${plain(row.command)}`,
    };
    if (!suggestInstall || !row.command.startsWith("intloom ")) return [line];
    suggestInstall = false;
    return [
      { text: m.installCli },
      { text: "  npm install -g intloom" },
      { text: "  bun add -g intloom" },
      line,
    ];
  });

  const output = lines.map(({ text, mark: rowMark }, i) => {
    if (!tty) return text;
    const status = rowMark ?? (i === 0 ? mark : undefined);
    const bullet = status
      ? statusMark(status, stream)
      : paint("muted", i === lines.length - 1 ? "└" : "│", stream);
    if (!text) return bullet;
    return `${bullet}  ${i === 0 ? paint("bold", text, stream) : text}`;
  });
  stream.write(`${output.join("\n")}\n`);
}
