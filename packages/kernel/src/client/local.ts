import { fork } from "node:child_process";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fromErrorData, type LoomErrorData } from "../errors.ts";
import { dataDirectory, resolvePath, type DataOptions } from "../paths.ts";
import { readEndpoint } from "../persistence/endpoint.ts";
import { discoverOwner, isRunning } from "../persistence/discovery.ts";
import { connectKernel } from "./http.ts";

export async function probeKernel(
  options: DataOptions = {},
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  let dataDir: string;
  try {
    dataDir = await realpath(dataDirectory(options));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }

  async function connect(owner: { port: number; instanceId: string }) {
    const client = await connectKernel(owner.port, signal);
    if (
      client.info.instanceId !== owner.instanceId ||
      client.info.dataDir !== dataDir
    )
      throw new Error(
        "The HTTP service does not match the Kernel owner of this data directory",
      );
    return client;
  }

  for (let attempt = 1; ; attempt++) {
    const hint = await readEndpoint(dataDir);
    if (!hint) break;
    try {
      if (!isRunning(hint.pid)) break;
      return await connect(hint);
    } catch (error) {
      signal?.throwIfAborted();
      // A slow commit can block both the host's event loop and SQLite readers.
      // Refresh the hint and retry only the readiness GET in that case.
      if (error instanceof DOMException && error.name === "TimeoutError") {
        if (attempt < 3) continue;
        throw error;
      }
      const owner = await discoverOwner(dataDir, signal);
      if (!owner) return;
      if (owner.instanceId === hint.instanceId && owner.port === hint.port)
        throw error;
      return connect(owner);
    }
  }
  const owner = await discoverOwner(dataDir, signal);
  if (owner) return connect(owner);
}

export async function acquireKernel(
  options: DataOptions & {
    globalModulesDir?: string;
    /** Names reserved for one Run, excluded from a newly started host. */
    omitStartupEnv?: readonly string[];
  } = {},
  signal?: AbortSignal,
) {
  const location =
    options.dataDir === undefined ? {} : { dataDir: options.dataDir };
  let client = await probeKernel(location, signal);
  const directory =
    options.globalModulesDir && resolve(options.globalModulesDir);
  if (!client) {
    signal?.throwIfAborted();
    const env = { ...process.env };
    for (const name of options.omitStartupEnv ?? []) delete env[name];
    const child = fork(
      new URL("../service/daemon.js", import.meta.url),
      [dataDirectory(location), ...(directory ? [directory] : [])],
      {
        detached: true,
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        execArgv: [],
        execPath: process.versions.bun ? "node" : process.execPath,
        env,
      },
    );
    const startup = await new Promise<Error | undefined>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) =>
        resolve(new Error(`Kernel exited during startup (${code})`)),
      );
      child.once("message", (message) => {
        const result = message as {
          ready?: boolean;
          error?: string;
          failure?: LoomErrorData;
        };
        if (result.ready) resolve(undefined);
        else if (result.failure) resolve(fromErrorData(result.failure));
        else resolve(new Error(result.error ?? "Kernel failed to start"));
      });
    });
    child.unref();
    // Another simultaneous starter may have won the same scheduling claim.
    client = await probeKernel(location, signal);
    if (!client)
      throw startup ?? new Error("Kernel exited before it became ready");
  }
  if (
    directory &&
    (await resolvePath(directory, "/")) !== client.info.globalModulesDir
  )
    throw new Error(
      `Requested ${directory}, but this Kernel uses a different global modules directory: ${client.info.globalModulesDir ?? "(none)"}`,
    );
  return client;
}
