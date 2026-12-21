import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { satisfies } from "semver";
import { z } from "zod";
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
  type AffectedRun,
} from "../protocol/control.ts";
import type { KernelEndpoint } from "../protocol/service.ts";
import { kernelBuild } from "../service/release.ts";
import { post } from "./http.ts";

function prefix(info: KernelEndpoint) {
  if (info.controlVersion === kernelControlVersion) return controlPrefix;
  if (
    info.controlVersion === undefined &&
    info.protocolVersion === "0.13" &&
    satisfies(info.kernelVersion, "0.6.x")
  )
    return "/v0.13/";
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

const legacyPage = z.object({
  entries: z.array(
    z.object({
      runId: z.uuid(),
      loom: z.object({ name: z.string().min(1) }),
      entryKind: z.enum(["code", "agent", "workflow"]),
    }),
  ),
  nextCursor: z.string().min(1).optional(),
});

export async function kernelImpact(info: KernelEndpoint, signal?: AbortSignal) {
  const route = prefix(info);
  if (route === controlPrefix)
    return impactSchema.parse(await post(info, `${route}impact`, "{}", signal));
  // These are the only two 0.13 calls the upgrade bridge needs: runs and stop.
  const runs: AffectedRun[] = [];
  let cursor: string | undefined;
  do {
    const page = legacyPage.parse(
      await post(
        info,
        `${route}runs`,
        JSON.stringify({ active: true, cursor }),
        signal,
      ),
    );
    for (const { runId, loom, entryKind } of page.entries)
      runs.push({
        runId,
        name: loom.name,
        kind: entryKind,
        action: "terminate",
      });
    cursor = page.nextCursor;
  } while (cursor);
  return { runs, busy: false };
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
    legacy: info.controlVersion === undefined,
    ...(await kernelImpact(info, signal)),
  };
}

export class KernelUpgradeRequiredError extends LoomError {
  constructor(readonly plan: KernelUpgradePlan) {
    super(
      "execution",
      plan.busy
        ? "Kernel has operations in progress. Retry after they finish."
        : plan.legacy
          ? "Wait for active Runs to finish or explicitly confirm terminating them before upgrading this Kernel."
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
  if (plan.legacy) {
    const current = await kernelImpact(info);
    if (
      current.runs.some(
        (item) => !plan.runs.some((run) => isDeepStrictEqual(run, item)),
      )
    )
      throw new KernelUpgradeRequiredError({ ...plan, ...current });
    const stopped = await requestKernelStop(info, current.runs.length > 0);
    if (stopped.status !== "stopped")
      throw new KernelUpgradeRequiredError({
        ...plan,
        ...(await kernelImpact(info)),
        busy: true,
      });
    return;
  }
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
