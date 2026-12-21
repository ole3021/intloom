import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gt } from "semver";
import { LoomError } from "../errors.ts";
import {
  dataDirectory,
  dataRoot,
  resolvePath,
  type DataOptions,
} from "../paths.ts";
import { readEndpoint } from "../persistence/endpoint.ts";
import {
  discoverOwner,
  installedRelease,
  isRunning,
} from "../persistence/discovery.ts";
import { preventDowngrade } from "../persistence/release.ts";
import { kernelBuild } from "../service/release.ts";
import {
  kernelProtocolVersion,
  type KernelEndpoint,
} from "../protocol/service.ts";
import type { KernelUpgradePlan } from "../protocol/control.ts";
import { businessClient, inspectEndpoint } from "./http.ts";
import {
  handoff,
  kernelImpact,
  KernelUpgradeRequiredError,
  planKernelUpgrade,
} from "./control.ts";
import { launchRuntime, prepareRuntime, verifyRuntime } from "./runtime.ts";

export async function discoverKernel(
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
    const info = await inspectEndpoint(owner.port, signal);
    if (info.instanceId !== owner.instanceId || info.dataDir !== dataDir)
      throw new Error(
        "The HTTP service does not match the Kernel owner of this data directory",
      );
    return info;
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

export async function probeKernel(
  options: DataOptions = {},
  signal?: AbortSignal,
) {
  const info = await discoverKernel(options, signal);
  return info && businessClient(info);
}

export interface AcquireKernelOptions extends DataOptions {
  globalModulesDir?: string;
  /** Names reserved for one Run, excluded from a newly started host. */
  omitStartupEnv?: readonly string[];
  /** Use an already compatible host without replacing it on a read. */
  readOnly?: boolean;
  confirmUpgrade?: (
    plan: KernelUpgradePlan,
  ) => boolean | "wait" | Promise<boolean | "wait">;
}

export async function acquireKernel(
  options: AcquireKernelOptions = {},
  signal?: AbortSignal,
) {
  const location =
    options.dataDir === undefined ? {} : { dataDir: options.dataDir };
  const previous = await discoverKernel(location, signal);
  const directory =
    options.globalModulesDir && resolve(options.globalModulesDir);
  async function connect(info: KernelEndpoint) {
    const client = businessClient(info);
    if (
      directory &&
      (await resolvePath(directory, "/")) !== info.globalModulesDir
    )
      throw new Error(
        `Requested ${directory}, but this Kernel uses a different global modules directory: ${info.globalModulesDir ?? "(none)"}`,
      );
    return client;
  }
  const build = kernelBuild();
  if (
    previous &&
    (previous.accepting === false ||
      previous.buildId === build.buildId ||
      gt(previous.kernelVersion, build.kernelVersion) ||
      (options.readOnly && previous.protocolVersion === kernelProtocolVersion))
  ) {
    return connect(previous);
  }
  const dataDir = previous?.dataDir ?? (await dataRoot(location));
  const saved = await installedRelease(dataDir);
  const selected = saved?.handoff?.target ?? saved?.release;
  if (selected) preventDowngrade(selected.kernelVersion, build.kernelVersion);
  let plan = previous && (await planKernelUpgrade(previous, signal));
  if (
    previous &&
    plan &&
    (plan.busy || plan.runs.some((run) => run.action !== "wait"))
  ) {
    const decision = await options.confirmUpgrade?.(plan);
    if (decision === "wait") {
      while (plan.busy || plan.runs.length) {
        await delay(500, undefined, { signal });
        plan = { ...plan, ...(await kernelImpact(previous, signal)) };
      }
    } else if (!decision || plan.busy)
      throw new KernelUpgradeRequiredError(plan);
  }
  signal?.throwIfAborted();
  const release =
    selected?.buildId === build.buildId
      ? selected
      : await prepareRuntime(dataDir, build, signal);
  if (release === selected) await verifyRuntime(dataDir, release, signal);
  let stopped = false;
  try {
    await launchRuntime(
      dataDir,
      release,
      directory ?? previous?.globalModulesDir,
      options.omitStartupEnv,
      async () => {
        signal?.throwIfAborted();
        if (previous && plan) {
          await handoff(previous, release, plan);
          stopped = true;
        }
      },
    );
  } catch (error) {
    // Simultaneous starters may have raced for the same scheduling claim.
    const current = await discoverKernel({ dataDir });
    if (current?.runtimeId === release.runtimeId) return connect(current);
    if (
      !stopped ||
      current ||
      !saved ||
      saved.release.runtimeId !== previous?.runtimeId
    )
      throw error;
    try {
      await verifyRuntime(dataDir, saved.release);
      await launchRuntime(
        dataDir,
        saved.release,
        previous.globalModulesDir,
        options.omitStartupEnv,
      );
    } catch (recovery) {
      throw new LoomError(
        "internal",
        "Kernel upgrade failed. Retry startup with the target client.",
        {
          cause: error,
          details: {
            reason: "upgrade-failed",
            recovery:
              recovery instanceof Error
                ? recovery.message
                : "Failed to restore the previous Kernel",
          },
        },
      );
    }
    throw new LoomError(
      "execution",
      "Kernel upgrade failed. The previous Kernel has been restarted.",
      {
        cause: error,
        details: { reason: "upgrade-rolled-back" },
      },
    );
  }
  const endpoint = await discoverKernel({ dataDir }, signal);
  if (!endpoint) throw new Error("Kernel exited before it became ready");
  return connect(endpoint);
}
