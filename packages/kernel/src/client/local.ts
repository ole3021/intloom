import { fork } from "node:child_process";
import { resolve } from "node:path";
import { dataDirectory, resolvePath, type DataOptions } from "../paths.ts";
import { discoverOwner } from "../persistence/discovery.ts";
import { connectKernel } from "./http.ts";

export async function probeKernel(options: DataOptions = {}) {
  const owner = await discoverOwner(options);
  if (!owner) return;
  const client = await connectKernel(owner.port);
  if (
    client.info.instanceId !== owner.instanceId ||
    client.info.dataDir !== owner.dataDir
  )
    throw new Error(
      "The HTTP service does not match the Kernel owner of this data directory",
    );
  return client;
}

export async function acquireKernel(
  options: DataOptions & {
    globalModulesDir?: string;
    /** Names reserved for one Run, excluded from a newly started host. */
    omitStartupEnv?: readonly string[];
  } = {},
) {
  const location =
    options.dataDir === undefined ? {} : { dataDir: options.dataDir };
  let client = await probeKernel(location);
  const directory =
    options.globalModulesDir && resolve(options.globalModulesDir);
  if (!client) {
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
    const startup = await new Promise<string | undefined>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) =>
        resolve(`Kernel exited during startup (${code})`),
      );
      child.once("message", (message) => {
        const result = message as { ready?: boolean; error?: string };
        resolve(
          result.ready ? undefined : (result.error ?? "Kernel failed to start"),
        );
      });
    });
    child.unref();
    // Another simultaneous starter may have won the same scheduling claim.
    client = await probeKernel(location);
    if (!client)
      throw new Error(startup ?? "Kernel exited before it became ready");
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
