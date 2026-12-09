import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import type { KernelClient } from "@intloom/kernel/client";
import type { RunOutcome } from "@intloom/kernel/protocol";
import type { RunHost } from "./io.ts";

export async function offerDeliveredFiles(
  client: KernelClient,
  outcome: RunOutcome,
  host: RunHost,
  signal: AbortSignal,
) {
  const locate = (path: string) =>
    client.call("locateRunFile", { runId: outcome.runId, path }, signal);
  const choices: string[] = [];
  for (const path of new Set(outcome.files.map((file) => file.path))) {
    const location = await locate(path);
    if (location.status === "available") {
      choices.push(path);
      host.stderr(`${choices.length}. ${path}`);
    } else {
      host.stderr(
        location.status === "outside-work-dir"
          ? `Outside the Run working directory: ${path}`
          : `File unavailable: ${path}`,
      );
    }
  }
  if (!choices.length) return;
  const reader = createInterface({
    input: host.stdin ?? process.stdin,
    terminal: false,
    signal,
  });
  try {
    host.stderr("Open a delivered file by number, or press Enter to leave:");
    for await (const input of reader) {
      const selection = input.trim();
      if (!selection) break;
      const path = choices[Number(selection) - 1];
      if (!/^[1-9]\d*$/.test(selection) || path === undefined) {
        host.stderr("Choose a listed file number, or press Enter to leave.");
        continue;
      }
      const current = await locate(path);
      if (current.status !== "available") {
        host.stderr(`Cannot open ${path}: ${current.status}.`);
        continue;
      }
      const opener = process.platform === "darwin" ? "open" : "xdg-open";
      try {
        await promisify(execFile)(opener, [current.path], { signal });
        host.stderr(`Sent to the system opener: ${current.path}`);
      } catch {
        signal.throwIfAborted();
        host.stderr(`Could not open ${current.path} with ${opener}.`);
      }
      host.stderr("Enter another file number, or press Enter to leave:");
    }
  } finally {
    reader.close();
  }
  signal.throwIfAborted();
}
