import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { fork } from "node:child_process";
import { join } from "node:path";
import { fromErrorData, LoomError, type LoomErrorData } from "../errors.ts";
import { captureRuntime } from "../installations/snapshot.ts";
import { runtimeDirectory, runtimesDirectory } from "../paths.ts";
import type { KernelRelease } from "../protocol/control.ts";
import { kernelBuild, kernelRoot } from "../service/release.ts";

export function runtimeEntry(dataDir: string, release: KernelRelease) {
  return join(
    runtimeDirectory(dataDir, release.runtimeId),
    "kernel",
    "dist",
    "service",
    "daemon.js",
  );
}

export async function verifyRuntime(
  dataDir: string,
  release: KernelRelease,
  signal?: AbortSignal,
) {
  const kernel = join(runtimeDirectory(dataDir, release.runtimeId), "kernel");
  if (
    kernelBuild(kernel).buildId !== release.buildId ||
    (await captureRuntime(kernel, undefined, signal)) !== release.runtimeId
  )
    throw new LoomError(
      "load",
      "The installed Kernel runtime or its dependencies have changed",
      {
        details: { reason: "changed-runtime", runtimeId: release.runtimeId },
      },
    );
}

export async function prepareRuntime(
  dataDir: string,
  build: ReturnType<typeof kernelBuild>,
  signal?: AbortSignal,
) {
  const base = runtimesDirectory(dataDir);
  await mkdir(base, { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(join(base, ".prepare-"));
  try {
    const runtimeId = await captureRuntime(kernelRoot, stage, signal);
    const release = { ...build, runtimeId };
    if (kernelBuild(join(stage, "kernel")).buildId !== build.buildId)
      throw new LoomError(
        "load",
        "The Kernel package changed during preparation",
      );
    signal?.throwIfAborted();
    try {
      await rename(stage, runtimeDirectory(dataDir, runtimeId));
    } catch (error) {
      if (
        !["EEXIST", "ENOTEMPTY"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        throw error;
      await verifyRuntime(dataDir, release, signal);
    }
    return release;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function launchRuntime(
  dataDir: string,
  release: KernelRelease,
  directory: string | undefined,
  omitStartupEnv: readonly string[] = [],
  beforeStart?: () => Promise<void>,
) {
  const env = { ...process.env };
  for (const name of omitStartupEnv) delete env[name];
  const child = fork(
    runtimeEntry(dataDir, release),
    [release.runtimeId, dataDir, ...(directory ? [directory] : [])],
    {
      detached: true,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: [],
      execPath: process.versions.bun ? "node" : process.execPath,
      env,
    },
  );
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) =>
        reject(new Error(`Kernel exited during startup (${code})`)),
      );
      child.on(
        "message",
        (message: {
          prepared?: KernelRelease;
          ready?: boolean;
          error?: string;
          failure?: LoomErrorData;
        }) => {
          if (message.prepared) {
            const { buildId, runtimeId, kernelVersion } = message.prepared;
            if (
              buildId !== release.buildId ||
              runtimeId !== release.runtimeId ||
              kernelVersion !== release.kernelVersion
            )
              return reject(
                new Error(
                  "The prepared Kernel does not match the selected release",
                ),
              );
            void Promise.resolve(beforeStart?.())
              .then(() => child.send("start"))
              .catch(reject);
          } else if (message.ready) resolve();
          else if (message.failure) reject(fromErrorData(message.failure));
          else reject(new Error(message.error ?? "Kernel failed to start"));
        },
      );
    });
  } finally {
    if (child.connected) child.disconnect();
    child.unref();
  }
}
