import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import type { WorkspaceOptions } from "../operations/workspace.ts";
import { color } from "./ui/chrome.tsx";
import { Workspace } from "./workspace.tsx";

export async function runWorkspace(options: WorkspaceOptions): Promise<void> {
  const renderer = await createCliRenderer({
    screenMode: "alternate-screen",
    consoleMode: "disabled",
    backgroundColor: color.canvas,
    useMouse: false,
    exitOnCtrlC: true,
    exitSignals: [],
  });
  const signals = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
  function shutdown(signal: keyof typeof signals) {
    process.exitCode = signals[signal];
    renderer.destroy();
  }
  for (const signal of Object.keys(signals)) process.on(signal, shutdown);
  try {
    renderer.keyInput.on("keypress", (key) => {
      if (
        (key.ctrl && key.name === "u") ||
        ((key.ctrl || key.meta || key.shift || key.super) &&
          ["return", "enter", "kpenter", "tab"].includes(key.name))
      ) {
        key.preventDefault();
        key.stopPropagation();
      }
    });
    createRoot(renderer).render(<Workspace {...options} />);
    await renderer.closed;
  } finally {
    for (const signal of Object.keys(signals)) process.off(signal, shutdown);
    renderer.destroy();
  }
}
