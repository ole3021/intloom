import { fork } from "node:child_process";
import { fromErrorData, LoomError, type LoomErrorData } from "../errors.ts";
import type {
  AgentObservation,
  AgentRequest,
  AgentToolInvoker,
} from "../executions/contracts.ts";
import type {
  Model,
  ModelRef,
  ProviderConnection,
  ProviderInfo,
} from "./contracts.ts";

export type ProviderJob =
  | { action: "status" | "models" | "logout" }
  | { action: "login"; stdin: boolean }
  | { action: "generate"; ref: ModelRef; request: AgentRequest };
export type ProviderStatus = ProviderInfo["status"];
export type ProviderSession = {
  status: ProviderStatus;
  accountKey?: string;
};
type Results = {
  status: ProviderSession;
  models: Model[];
  login: undefined;
  logout: undefined;
  generate: { text: string; facts: AgentObservation };
};
export type ProviderReply =
  | { kind: "done"; result: Results[keyof Results] }
  | { kind: "error"; error: LoomErrorData }
  | { kind: "ready" }
  | { kind: "request" }
  | { kind: "receipt"; facts: AgentObservation }
  | { kind: "tool"; name: string; input: Parameters<AgentToolInvoker>[1] };

function providerEnvironment() {
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" };
  for (const name of [
    "HOME",
    "USER",
    "LOGNAME",
    "LANG",
    "LC_ALL",
    "DBUS_SESSION_BUS_ADDRESS",
    "XDG_RUNTIME_DIR",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "XAUTHORITY",
  ]) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return env;
}

const refreshing = new Map<string, Promise<void>>();

export async function runProvider<Job extends ProviderJob>(
  connection: ProviderConnection,
  job: Job,
  signal?: AbortSignal,
  invokeTool?: AgentToolInvoker,
  recordReceipt?: (facts: AgentObservation) => void,
  requestStarted?: () => void,
): Promise<Results[Job["action"]]> {
  signal?.throwIfAborted();
  // Only the scheduling host renews a rotating token. Release the next reader
  // once the child has stored its replacement, before inference or any tools.
  let release: (() => void) | undefined;
  if (
    connection.authMethod === "chatgpt_oauth" &&
    (job.action === "models" || job.action === "generate")
  ) {
    const key = JSON.stringify([
      connection.dataDir,
      connection.type,
      connection.instance,
    ]);
    while (refreshing.has(key)) {
      await refreshing.get(key);
      signal?.throwIfAborted();
    }
    refreshing.set(
      key,
      new Promise<void>((resolve) => {
        release = () => {
          refreshing.delete(key);
          release = undefined;
          resolve();
        };
      }),
    );
  }
  try {
    return await new Promise<Results[Job["action"]]>((resolve, reject) => {
      const login = job.action === "login";
      const child = fork(new URL("./worker.js", import.meta.url), [], {
        env: providerEnvironment(),
        execPath: process.versions.bun ? "node" : process.execPath,
        execArgv: [],
        stdio: [
          login && connection.authMethod === "api_key" ? "inherit" : "ignore",
          "ignore",
          login ? "inherit" : "ignore",
          "ipc",
        ],
      });
      const abort = () => {
        child.kill();
        reject(signal?.reason);
      };
      signal?.addEventListener("abort", abort, { once: true });
      const failed = () =>
        reject(
          new LoomError("execution", "Provider process ended unexpectedly"),
        );
      let onExit: () => void = failed;
      child.on("error", failed);
      child.once("exit", () => {
        signal?.removeEventListener("abort", abort);
        onExit();
      });
      child.on("message", async (message: ProviderReply) => {
        if (signal?.aborted) return;
        switch (message.kind) {
          case "ready":
            release?.();
            return;
          case "error":
          case "done": {
            const finish = () =>
              message.kind === "error"
                ? reject(fromErrorData(message.error))
                : resolve(message.result as Results[Job["action"]]);
            // The login process restores its inherited TTY again on exit.
            // Wait for it before returning input to the workspace.
            if (login) onExit = finish;
            child.disconnect();
            if (!login) finish();
            return;
          }
          case "request":
            requestStarted?.();
            return;
          case "receipt":
            recordReceipt?.(message.facts);
            return;
          case "tool":
            try {
              if (!invokeTool)
                throw new LoomError(
                  "internal",
                  "No Agent tool executor is available",
                );
              const result = await invokeTool(message.name, message.input);
              if (child.connected) child.send(result);
            } catch (error) {
              child.kill();
              reject(
                error instanceof LoomError
                  ? error
                  : new LoomError("execution", "Agent tool call failed"),
              );
            }
        }
      });
      child.send({ connection, job });
    });
  } finally {
    release?.();
  }
}
