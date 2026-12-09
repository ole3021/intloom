import { spawn } from "node:child_process";
import {
  processInputSchema,
  type ProcessTools,
  type ProcessReceipt,
} from "@intloom/loom-sdk/framework";
import { isWithin } from "../paths.ts";
import { LoomError } from "../errors.ts";
import { parseToolInput } from "./input.ts";
import {
  spawnTracked,
  type RegisterProcess,
} from "../executions/process/spawn.ts";

export class Processes {
  readonly #active = new Set<{
    cwd: string;
    stop: () => void;
    done: Promise<unknown>;
  }>();

  constructor(
    private readonly signal: AbortSignal,
    private readonly options: {
      env?: Readonly<Record<string, string>>;
      registerProcess?: RegisterProcess;
    } = {},
  ) {}

  readonly tools: ProcessTools = {
    run: async (input) => {
      const request = parseToolInput("process.run", processInputSchema, input);
      this.signal.throwIfAborted();
      const start = Date.now();
      const startedAt = new Date(start).toISOString();
      let stop = () => {};
      const done = new Promise<ProcessReceipt>((resolve, reject) => {
        const launch = spawnTracked(
          () =>
            spawn(request.command, [...request.args], {
              cwd: request.cwd,
              env: { ...(this.options.env ?? process.env), ...request.env },
              shell: false,
              detached: process.platform !== "win32",
              stdio: ["ignore", "pipe", "pipe"],
            }),
          this.options.registerProcess,
        );
        const { child } = launch;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let escalation: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;
        let stopped = false;
        let closed = false;
        let failure: unknown;
        let launchError: string | undefined;
        let remaining = request.maxOutputBytes ?? 1024 * 1024;
        let truncated = false;
        const output = { stdout: "", stderr: "" };
        const decoders = {
          stdout: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }),
          stderr: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }),
        };
        const kill = (signal: NodeJS.Signals) => {
          if (!child.pid) return;
          if (process.platform === "win32") {
            const killer = spawn(
              "taskkill",
              ["/pid", String(child.pid), "/t", "/f"],
              { stdio: "ignore" },
            );
            killer.on("error", () => child.kill(signal));
          } else {
            try {
              process.kill(-child.pid, signal);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ESRCH")
                failure ??= error;
            }
          }
        };
        stop = () => {
          if (stopped) return;
          stopped = true;
          kill("SIGTERM");
          escalation = setTimeout(() => kill("SIGKILL"), 250);
        };
        const abort = () => {
          failure ??= this.signal.reason;
          stop();
        };
        this.signal.addEventListener("abort", abort, { once: true });
        const decode = (stream: "stdout" | "stderr", bytes?: Uint8Array) => {
          if (failure) return;
          try {
            const text = decoders[stream].decode(bytes, {
              stream: bytes !== undefined,
            });
            for (const character of text) {
              const size = Buffer.byteLength(character, "utf8");
              if (size > remaining || truncated) {
                truncated = true;
                continue;
              }
              output[stream] += character;
              remaining -= size;
            }
          } catch (cause) {
            failure = new LoomError(
              "execution",
              `Process ${stream} is not valid UTF-8`,
              { cause },
            );
            if (!closed) stop();
          }
        };
        for (const stream of ["stdout", "stderr"] as const)
          child[stream].on("data", (bytes: Buffer) => decode(stream, bytes));
        child.on("error", (error) => {
          launchError = error.message;
        });
        child.on("exit", () => {
          if (process.platform !== "win32") kill("SIGKILL");
        });
        child.on("close", (exitCode, signal) => {
          closed = true;
          clearTimeout(timeout);
          clearTimeout(escalation);
          // A command's descendants belong to the same managed invocation.
          if (process.platform !== "win32") kill("SIGKILL");
          this.signal.removeEventListener("abort", abort);
          try {
            launch.closed();
          } catch (error) {
            failure ??= error;
          }
          decode("stdout");
          decode("stderr");
          if (failure) {
            reject(failure);
            return;
          }
          resolve({
            status: launchError
              ? "launch-failed"
              : timedOut
                ? "timed-out"
                : signal
                  ? "signaled"
                  : "exited",
            exitCode: launchError ? null : exitCode,
            signal,
            ...output,
            truncated,
            command: request.command,
            args: request.args,
            cwd: request.cwd,
            startedAt,
            durationMs: Date.now() - start,
            ...(launchError ? { error: launchError } : {}),
          });
        });
        if (request.timeoutMs)
          timeout = setTimeout(() => {
            timedOut = true;
            stop();
          }, request.timeoutMs);
        try {
          launch.started();
        } catch (error) {
          failure = error;
          stop();
        }
      });
      const active = { cwd: request.cwd, stop: () => stop(), done };
      this.#active.add(active);
      try {
        return await done;
      } finally {
        this.#active.delete(active);
      }
    },
  };

  async stop(directory?: string): Promise<void> {
    const active = [...this.#active].filter(
      (process) => directory === undefined || isWithin(directory, process.cwd),
    );
    for (const process of active) process.stop();
    await Promise.allSettled(active.map((process) => process.done));
  }
}
