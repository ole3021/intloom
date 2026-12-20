import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Target } from "../route.ts";
import { locale } from "../i18n/resolve.ts";

export async function launch(options: Target) {
  const child = spawn(
    process.execPath,
    [
      "--experimental-ffi",
      "--disable-warning=ExperimentalWarning",
      fileURLToPath(new URL("./start.js", import.meta.url)),
      JSON.stringify(options),
    ],
    { stdio: "inherit", env: { ...process.env, INTLOOM_CLI_LANG: locale } },
  );
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  const handlers = signals.map((signal) => {
    const forward = () => child.kill(signal);
    process.on(signal, forward);
    return () => process.off(signal, forward);
  });
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) =>
        resolve(
          code ??
            (signal === "SIGINT"
              ? 130
              : signal === "SIGTERM"
                ? 143
                : signal === "SIGHUP"
                  ? 129
                  : 1),
        ),
      );
    });
  } finally {
    for (const remove of handlers) remove();
  }
}
