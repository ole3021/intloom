import { resolve } from "node:path";

export const commandNames = [
  "init",
  "project",
  "loom",
  "run",
  "receipt",
  "runs",
  "state",
  "answer",
  "wait",
  "history",
  "result",
  "cancel",
  "pause",
  "abandon",
  "resume",
  "provider",
  "config",
  "kernel",
  "help",
] as const;

export interface Target {
  dataDir?: string;
  target?: string;
  runId?: string;
}
type Route =
  | { mode: "command"; args: string[] }
  | { mode: "usage" }
  | { mode: "workspace"; options: Target }
  | { mode: "follow"; runId: string; dataDir?: string };

export function isUuid(value: string): boolean {
  return (
    /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
      value,
    ) ||
    value === "00000000-0000-0000-0000-000000000000" ||
    value === "ffffffff-ffff-ffff-ffff-ffffffffffff"
  );
}

export function route(args: string[], terminal: boolean): Route {
  const [first, second] = args;
  if (
    args.length === 2 &&
    ((first === "open" && (second === "--help" || second === "-h")) ||
      (first === "help" && second === "open"))
  )
    return { mode: "command", args: ["--help"] };
  if (commandNames.some((name) => name === first))
    return { mode: "command", args };
  const optionsEnd = args.indexOf("--");
  const switches = optionsEnd === -1 ? args : args.slice(0, optionsEnd);
  if (
    switches.some((x) =>
      ["--help", "-h", "--version", "-V", "--json", "--json=true"].includes(x),
    )
  )
    return { mode: "command", args };
  const options: Target = {};
  let positional = false;
  for (let i = first === "open" ? 1 : 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg?.trim()) return { mode: "usage" };
    if (!positional && arg === "--") {
      positional = true;
      continue;
    }
    if (
      !positional &&
      (arg === "--data-dir" || arg.startsWith("--data-dir="))
    ) {
      const value = arg === "--data-dir" ? args[++i] : arg.slice(11);
      if (
        options.dataDir ||
        !value?.trim() ||
        (arg === "--data-dir" && value.startsWith("-"))
      )
        return { mode: "usage" };
      options.dataDir = resolve(value);
      continue;
    }
    if (!positional && arg.startsWith("-")) return { mode: "command", args };
    if (options.target || options.runId) return { mode: "usage" };
    if (isUuid(arg)) options.runId = arg.toLowerCase();
    else options.target = arg;
  }
  if (terminal) return { mode: "workspace", options };
  if (options.runId)
    return {
      mode: "follow",
      runId: options.runId,
      ...(options.dataDir && { dataDir: options.dataDir }),
    };
  if (!options.target && first !== "open")
    return { mode: "command", args: ["--help"] };
  return { mode: "usage" };
}
