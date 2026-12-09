import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { LoomError } from "@intloom/kernel/protocol";
import { InputError } from "./input.ts";
import { explainError } from "./output.ts";

export interface RunHost {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly prompt?: (text: string) => void;
  readonly stdin?: Readable;
  readonly terminal?: boolean;
  readonly signal?: AbortSignal;
}

/** Keep pasted lines between prompts; EOF leaves without accepting a default. */
export function terminalPrompts(host: RunHost, signal: AbortSignal) {
  const reader = createInterface({
    input: host.stdin ?? process.stdin,
    terminal: false,
    crlfDelay: Infinity,
    signal,
  });
  const lines = reader[Symbol.asyncIterator]();
  return {
    async ask(text: string): Promise<string | undefined> {
      signal.throwIfAborted();
      (host.prompt ?? host.stderr)(text);
      const line = await lines.next();
      signal.throwIfAborted();
      return line.done ? undefined : line.value;
    },
    close: () => reader.close(),
  };
}

export async function withCommandIO(
  name: string,
  json: boolean,
  host: RunHost,
  action: (signal: AbortSignal) => Promise<number>,
) {
  const controller = new AbortController();
  const interrupt = () => controller.abort("SIGINT");
  const terminate = () => controller.abort("SIGTERM");
  const signal = host.signal ?? controller.signal;
  if (!host.signal) {
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", terminate);
  }
  try {
    signal.throwIfAborted();
    return await action(signal);
  } catch (error) {
    const message = signal.aborted
      ? `Interrupted (${signal.reason})`
      : error instanceof Error
        ? error.message
        : String(error);
    if (json)
      host.stdout(
        JSON.stringify({
          command: name,
          error: {
            code: error instanceof InputError ? "INPUT_ERROR" : "CLI_ERROR",
            message,
            ...(error instanceof LoomError &&
              error.details && { details: error.details }),
          },
        }),
      );
    else {
      host.stderr(message);
      if (error instanceof LoomError) explainError(error, host.stderr, message);
    }
    if (signal.aborted) return signal.reason === "SIGTERM" ? 143 : 130;
    return error instanceof InputError ? 2 : 1;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}
