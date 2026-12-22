import { isDeepStrictEqual } from "node:util";
import { LoomError } from "../errors.ts";
import { snapshotJsonValue } from "../persistence/json.ts";
import type {
  AffectedRun,
  UpgradeRequest,
  UpgradeReport,
} from "../protocol/control.ts";
import type { RunLifecycle } from "./lifecycle.ts";
import type { RunRecords } from "./records.ts";
import { canContinue } from "./contracts.ts";

export function workflowHandoff(
  runs: RunRecords,
  active: ReadonlyMap<string, RunLifecycle>,
  busy: () => boolean,
  resume: (runId: string) => Promise<void>,
) {
  function impact() {
    const affected: AffectedRun[] = [];
    for (const runId of active.keys()) {
      const run = runs.progress(runId);
      const { loom, entryKind, phase, workflow, executionSettings } = run;
      const wait =
        (phase !== "running" && phase !== "preparing") ||
        (workflow && !canContinue(run)) ||
        !!workflow?.waitingFor;
      const step = workflow?.current ?? workflow?.next;
      affected.push({
        runId,
        name: loom.name,
        kind: entryKind,
        action: wait
          ? "wait"
          : entryKind === "workflow"
            ? "pause"
            : "terminate",
        ...(step && { step }),
        ...(entryKind === "workflow" &&
          executionSettings?.environmentNames.length && {
            needsEnvironment: true,
          }),
      });
    }
    return { runs: affected, busy: busy() };
  }
  async function restore(upgradeId: string) {
    const report: UpgradeReport = { upgradeId, resumed: [], paused: [] };
    for (const runId of runs.upgradePauses(upgradeId)) {
      try {
        await resume(runId);
        report.resumed.push(runId);
      } catch (error) {
        report.paused.push({
          runId,
          message:
            error instanceof Error
              ? error.message
              : "Unable to resume this Workflow",
        });
      }
    }
    runs.finishUpgrade(upgradeId);
    return report;
  }
  async function drain({ approved, ...handoff }: UpgradeRequest) {
    const current = impact();
    if (
      current.busy ||
      current.runs.some(
        (item) =>
          item.action !== "wait" &&
          !approved.some((row) => isDeepStrictEqual(row, item)),
      )
    )
      throw new LoomError(
        "execution",
        "Work changed during Kernel preflight. Review the current Runs and retry.",
        {
          details: {
            reason: "upgrade-plan-changed",
            busy: current.busy,
            runs: snapshotJsonValue(current.runs),
          },
        },
      );
    runs.beginUpgrade(handoff);
    const { upgradeId } = handoff;
    const results = await Promise.allSettled(
      current.runs.map(async ({ runId, action }) => {
        const lifecycle = active.get(runId);
        if (!lifecycle) return;
        if (action === "pause") lifecycle.pause({ type: "upgrade", upgradeId });
        if (action === "terminate") lifecycle.cancel("Kernel upgrade");
        await lifecycle.done;
      }),
    );
    const failure = results.find((result) => result.status === "rejected");
    if (failure) {
      const report = await restore(upgradeId);
      throw new LoomError(
        "execution",
        "Kernel could not stop all execution attempts. The current Kernel is still running.",
        {
          cause: failure.reason,
          details: { reason: "upgrade-interrupted", ...report },
        },
      );
    }
  }
  return { impact, drain, restore };
}
