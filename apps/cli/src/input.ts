import { readFile } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { Question } from "@intloom/kernel";
import type { AskSubmission, JsonValue } from "@intloom/loom-sdk/framework";

export type InputIssue =
  | "invalidJson"
  | "invalidEncoding"
  | "missingAnswer"
  | "singleAnswer"
  | "confirmation"
  | "unknownSlash"
  | "choicesArray"
  | "choiceOnly"
  | "customUnavailable"
  | "singleOnly"
  | "envName"
  | "missingEnv"
  | "invalidTarget"
  | "invalidPackage";

export class InputError extends Error {
  readonly reason: InputIssue;
  readonly field?: string;
  constructor(reason: InputIssue, field?: string) {
    super(reason);
    this.reason = reason;
    if (field) this.field = field;
  }
}

function readStdin(input: Readable, signal: AbortSignal): Promise<Buffer> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const finish = (error?: unknown) => {
      input.off("data", data);
      input.off("end", end);
      input.off("error", fail);
      signal.removeEventListener("abort", abort);
      input.pause();
      if (error !== undefined) reject(error);
      else resolve(Buffer.concat(chunks));
    };
    const data = (chunk: Buffer | string) => {
      chunks.push(Buffer.from(chunk));
    };
    const end = () => finish();
    const fail = (error: Error) => finish(error);
    const abort = () => finish(signal.reason);
    input.on("data", data);
    input.once("end", end);
    input.once("error", fail);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export function parseJsonInput(text: string): JsonValue {
  return JSON.parse(text, (_, value: unknown) => {
    if (typeof value === "number" && !Number.isFinite(value))
      throw new SyntaxError("Expected a finite number");
    return value;
  });
}

export async function readJsonInput(
  input: string | undefined,
  file: string | undefined,
  stdin: Readable,
  signal: AbortSignal,
): Promise<JsonValue> {
  const raw =
    file === "-"
      ? await readStdin(stdin, signal)
      : file !== undefined
        ? await readFile(file, { signal })
        : (input ?? "{}");
  try {
    const text =
      typeof raw === "string"
        ? raw
        : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
            raw,
          );
    return parseJsonInput(text);
  } catch (error) {
    throw new InputError(
      error instanceof SyntaxError ? "invalidJson" : "invalidEncoding",
    );
  }
}

export function answerFor(
  { questionId, question }: Question,
  args: readonly string[],
): AskSubmission {
  const [raw, custom] = args;
  const invalid = (reason: InputIssue) => new InputError(reason, questionId);
  if (raw === undefined) throw invalid("missingAnswer");
  if (
    raw === "/custom" &&
    args.length === 2 &&
    custom !== undefined &&
    question.mode === "single" &&
    question.allowCustom
  )
    return { status: "answered", value: { kind: "custom", text: custom } };
  if (args.length !== 1) throw invalid("singleAnswer");
  if (raw === "/skip" && question.allowSkip) return { status: "skipped" };
  if (raw === "/defer" && question.allowDefer) return { status: "deferred" };
  if (question.mode === "confirm") {
    if (raw !== "/true" && raw !== "/false") throw invalid("confirmation");
    return { status: "answered", value: raw === "/true" };
  }
  if (raw.startsWith("/") && !raw.startsWith("//"))
    throw invalid("unknownSlash");
  const text = raw.startsWith("//") ? raw.slice(1) : raw;
  if (question.mode === "text") return { status: "answered", value: text };
  if (question.mode === "single")
    return { status: "answered", value: { kind: "option", value: text } };
  let values: JsonValue;
  try {
    values = parseJsonInput(raw);
  } catch {
    throw invalid("choicesArray");
  }
  if (!Array.isArray(values)) throw invalid("choicesArray");
  return {
    status: "answered",
    value: values.map((item) =>
      typeof item === "string" ? { kind: "option", value: item } : item,
    ),
  };
}
