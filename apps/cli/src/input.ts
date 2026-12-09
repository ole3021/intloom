import { readFile } from "node:fs/promises";
import type { Readable } from "node:stream";
import type { AskSubmission, JsonValue } from "@intloom/loom-sdk/framework";
import type { Question } from "@intloom/kernel";

export class InputError extends Error {}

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
    return JSON.parse(text);
  } catch (error) {
    throw new InputError(
      error instanceof SyntaxError
        ? "Input must contain valid JSON."
        : "Input must be valid UTF-8.",
    );
  }
}

export function answerFor(
  { questionId, question }: Question,
  args: readonly string[],
): AskSubmission {
  const [raw, custom] = args;
  const invalid = (message: string) =>
    new InputError(`Question ${questionId}: ${message}`);
  if (raw === undefined) throw invalid("An answer is required.");
  if (
    raw === "/custom" &&
    args.length === 2 &&
    custom !== undefined &&
    question.mode === "single" &&
    question.allowCustom
  )
    return { status: "answered", value: { kind: "custom", text: custom } };
  if (args.length !== 1)
    throw invalid("Supply one answer, or /custom followed by its text.");
  if (raw === "/skip" && question.allowSkip) return { status: "skipped" };
  if (raw === "/defer" && question.allowDefer) return { status: "deferred" };
  if (question.mode === "confirm") {
    if (raw !== "/true" && raw !== "/false")
      throw invalid("Use /true or /false to answer a confirmation.");
    return { status: "answered", value: raw === "/true" };
  }
  if (raw.startsWith("/") && !raw.startsWith("//"))
    throw invalid(
      "Unknown or unavailable answer command. Use // for a literal slash.",
    );
  const text = raw.startsWith("//") ? raw.slice(1) : raw;
  if (question.mode === "text") return { status: "answered", value: text };
  if (question.mode === "single")
    return { status: "answered", value: { kind: "option", value: text } };
  let values: JsonValue;
  try {
    values = JSON.parse(raw);
  } catch {
    throw invalid("Supply a JSON array of choices.");
  }
  if (!Array.isArray(values)) throw invalid("Supply a JSON array of choices.");
  return {
    status: "answered",
    value: values.map((item) =>
      typeof item === "string" ? { kind: "option", value: item } : item,
    ),
  };
}
