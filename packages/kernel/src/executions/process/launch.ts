import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Peer, type RequestHandler } from "./protocol.ts";

export async function launchExecution(options: {
  nodePath: string;
  workDir: string;
  env: Readonly<Record<string, string>>;
  handle: RequestHandler;
  onProcess: (pid: number, active: boolean) => void;
}) {
  const child = spawn(
    options.nodePath,
    [fileURLToPath(new URL("./runner.js", import.meta.url))],
    {
      cwd: options.workDir,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  let failure: Error | undefined;
  let closed = false;
  const peer = new Peer(
    (message) =>
      new Promise<void>((resolve, reject) => {
        if (!child.connected) {
          reject(new Error("Execution process disconnected"));
          return;
        }
        child.send(message, (error) => (error ? reject(error) : resolve()));
      }),
    options.handle,
    (error) => {
      failure ??= error;
      child.kill("SIGKILL");
    },
  );
  child.on("message", (message) => peer.receive(message));
  child.stdout?.resume();
  child.stderr?.resume();
  child.on("error", (error) => {
    failure ??= error;
  });
  if (child.pid) options.onProcess(child.pid, true);
  const done = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
    error?: Error;
  }>((resolve) => {
    child.on("close", (code, signal) => {
      closed = true;
      peer.close();
      if (child.pid) options.onProcess(child.pid, false);
      const error =
        failure ??
        (code !== 0
          ? new Error(`Execution process exited (${signal ?? code})`)
          : undefined);
      resolve({ code, signal, ...(error ? { error } : {}) });
    });
  });
  return {
    peer,
    done,
    cancel(reason: string, graceMs: number) {
      if (closed) return;
      void peer.abort(reason).catch(() => {});
      const timer = setTimeout(() => {
        if (!closed) child.kill("SIGKILL");
      }, graceMs);
      void done.then(() => clearTimeout(timer));
    },
  };
}

export type ExecutionProcess = Awaited<ReturnType<typeof launchExecution>>;
