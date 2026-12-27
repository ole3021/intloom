import { CommandInputError } from "./errors.ts";
export function canPrompt({
  json,
  inputFile,
}: {
  json: boolean;
  inputFile?: string;
}) {
  return (
    !json &&
    inputFile !== "-" &&
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    process.stderr.isTTY
  );
}

export class PromptCancelled extends Error {}

export async function loadPrompts(
  command: "run" | "answer" | "kernel upgrade" | "abandon" | "project add",
  signal: AbortSignal,
) {
  if (process.env.TERM === "dumb")
    throw new CommandInputError((t) => t.noPrompts);
  const { prompts } = await import("./prompt-ui.ts");
  signal.throwIfAborted();
  return prompts(command, signal);
}
