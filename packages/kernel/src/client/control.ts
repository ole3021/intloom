import { randomUUID } from "node:crypto";
import { LoomError } from "../errors.ts";
import { snapshotJsonValue } from "../persistence/json.ts";
import { preventDowngrade } from "../persistence/release.ts";
import {
  controlPrefix,
  kernelControlVersion,
  impactSchema,
  stopResultSchema,
  upgradeResultSchema,
  type KernelRelease,
  type KernelUpgradePlan,
} from "../protocol/control.ts";
import type { KernelEndpoint } from "../protocol/service.ts";
import { kernelBuild } from "../service/release.ts";
import { post } from "./http.ts";

function prefix(info: KernelEndpoint) {
  if (info.controlVersion === kernelControlVersion) return controlPrefix;
  throw new LoomError(
    "validation",
    `Kernel ${info.kernelVersion} does not support lifecycle control ${kernelControlVersion}`,
    {
      details: {
        reason: "unsupported-kernel-control",
        kernelVersion: info.kernelVersion,
        protocolVersion: info.protocolVersion,
      },
    },
  );
}

export async function requestKernelStop(
  info: KernelEndpoint,
  force: boolean,
  signal?: AbortSignal,
) {
  return stopResultSchema.parse(
    await post(info, `${prefix(info)}stop`, JSON.stringify({ force }), signal),
  );
}

export async function kernelImpact(info: KernelEndpoint, signal?: AbortSignal) {
  return impactSchema.parse(
    await post(info, `${prefix(info)}impact`, "{}", signal),
  );
}

export function needsUpgrade(info: KernelEndpoint, build = kernelBuild()) {
  preventDowngrade(info.kernelVersion, build.kernelVersion);
  return (
    info.kernelVersion !== build.kernelVersion || info.buildId !== build.buildId
  );
}

export async function planKernelUpgrade(
  info: KernelEndpoint,
  signal?: AbortSignal,
): Promise<KernelUpgradePlan | undefined> {
  const build = kernelBuild();
  if (!needsUpgrade(info, build)) return;
  return {
    instanceId: info.instanceId,
    fromVersion: info.kernelVersion,
    toVersion: build.kernelVersion,
    ...(await kernelImpact(info, signal)),
  };
}

export class KernelUpgradeRequiredError extends LoomError {
  constructor(readonly plan: KernelUpgradePlan) {
    super(
      "execution",
      plan.busy
        ? "Kernel has operations in progress. Retry after they finish."
        : "Review the active Runs before upgrading the Kernel. Retrying an uncommitted Step may repeat file, Store, model and external operations.",
      {
        details: {
          reason: "kernel-upgrade-required",
          plan: snapshotJsonValue(plan),
        },
      },
    );
  }
}

export async function handoff(
  info: KernelEndpoint,
  target: KernelRelease,
  plan: KernelUpgradePlan,
) {
  const upgradeId = randomUUID();
  const result = upgradeResultSchema.parse(
    await post(
      info,
      `${controlPrefix}upgrade`,
      JSON.stringify({ target, upgradeId, approved: plan.runs }),
    ),
  );
  if (result.upgradeId !== upgradeId)
    throw new Error("The Kernel confirmed a different upgrade");
}
