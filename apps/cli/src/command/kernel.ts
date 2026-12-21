import type { KernelEndpoint } from "@intloom/kernel/protocol";
import type { CommandContext } from "@stricli/core";
import {
  buildCommand,
  buildRouteMap,
  type StricliProcess,
} from "@stricli/core";
import { ServiceError } from "../i18n/common.ts";
import { clientFor, location, upgradeText } from "./client.ts";
import { messages as m } from "./messages.ts";
import {
  type Common,
  cli,
  common,
  flag,
  force,
  globalModulesDir,
} from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";
import { action } from "./terminal.ts";

type KernelFlags = Common & {
  force?: boolean;
  globalModulesDir?: string;
  confirm?: boolean;
  wait?: boolean;
  plan?: boolean;
};
function readyText(info: KernelEndpoint) {
  const lines = [
    `${info.accepting === false ? m.kernelDraining : m.ready}  ${info.kernelVersion}`,
    `${m.instance}  ${info.instanceId}`,
    `${m.dataDirLabel}  ${info.dataDir}`,
    `${m.npmDirectory}  ${info.globalModulesDir ?? m.none}`,
  ];
  if (info.runtimeId) lines.push(`Runtime  ${info.runtimeId}`);
  if (info.upgrade) {
    lines.push(`${m.upgradeReport}  ${info.upgrade.upgradeId}`);
    for (const id of info.upgrade.resumed) lines.push(`${m.resumed}  ${id}`);
    for (const { runId, message } of info.upgrade.paused)
      lines.push(`${m.paused}  ${runId}  ${message}`);
  }
  return lines;
}

function control(
  io: StricliProcess,
  operation: "status" | "stop" | "start" | "restart" | "upgrade",
  flags: KernelFlags,
) {
  return perform(io, "kernel", flags, async (signal) => {
    if ([flags.confirm, flags.wait, flags.plan].filter(Boolean).length > 1)
      throw new UsageError((t) => t.upgradeFlagConflict);
    const { discoverKernel, planKernelUpgrade } = await import(
      "@intloom/kernel/client"
    );
    const previous =
      operation === "start"
        ? undefined
        : await discoverKernel(location(flags), signal);
    if (operation === "status") {
      return report(
        flags,
        "kernel",
        previous
          ? {
              status: previous.accepting === false ? "stopping" : "ready",
              ...previous,
            }
          : { status: "stopped" },
        () =>
          previous
            ? readyText(previous)
            : `${m.notStarted}  ${location(flags).dataDir ?? "~/.intloom"}`,
      );
    }
    const plan =
      previous && (flags.plan || operation === "restart")
        ? await planKernelUpgrade(previous, signal)
        : undefined;
    if (flags.plan) {
      return report(
        flags,
        "kernel",
        plan
          ? { status: "upgrade-available", plan }
          : { status: previous ? "current" : "stopped" },
        () =>
          plan
            ? upgradeText(plan)
            : previous
              ? readyText(previous)
              : m.notStarted,
      );
    }
    const restart = operation === "restart" && !plan;
    if (restart || operation === "stop") {
      const receipt = previous
        ? await (await import("../operations/kernel.ts")).stopKernel(
            previous,
            flags.force === true,
            signal,
          )
        : { status: "stopped" };
      if (receipt.status === "confirmation-required") {
        return report(
          { ...flags, mark: "waiting" },
          "kernel",
          receipt,
          () => [
            operation === "stop" ? m.blockedStop : m.blockedRestart,
            action(m.viewRuns, cli(flags, "runs", "--active")),
            m.forceWarning,
          ],
          1,
        );
      }
      if (operation === "stop") {
        return report(
          { ...flags, mark: "done" },
          "kernel",
          receipt,
          () =>
            `${m.stopped}  ${previous?.dataDir ?? location(flags).dataDir ?? "~/.intloom"}`,
        );
      }
    }
    signal.throwIfAborted();
    const modules = flags.globalModulesDir ?? previous?.globalModulesDir;
    const client = await clientFor(
      modules ? { ...flags, globalModulesDir: modules } : flags,
      signal,
      flags.confirm ? "confirm" : flags.wait ? "wait" : "auto",
    ).catch((error: unknown) => {
      if (restart && previous) throw new ServiceError("restart", error);
      throw error;
    });
    signal.throwIfAborted();
    return report(
      { ...flags, mark: "done" },
      "kernel",
      { status: "ready", ...client.info },
      () => readyText(client.info),
    );
  });
}
export const kernel = buildRouteMap({
  docs: { brief: m.kernel },
  routes: {
    upgrade: buildCommand({
      docs: {
        brief: m.kernelUpgrade,
        customUsage: ["[--plan | --wait | --confirm] [--json]"],
        fullDescription: m.kernelUpgradeOverview,
      },
      parameters: {
        flags: {
          ...common,
          plan: flag(m.upgradePlan),
          wait: flag(m.waitForRuns),
          confirm: flag(m.confirmUpgrade),
          globalModulesDir,
        },
      },
      func(
        this: CommandContext,
        flags: Common & {
          confirm: boolean;
          wait: boolean;
          plan: boolean;
          globalModulesDir?: string;
        },
      ) {
        return control(this.process, "upgrade", flags);
      },
    }),
    status: buildCommand({
      docs: { brief: m.kernelStatus },
      parameters: { flags: common },
      func(this: CommandContext, flags: Common) {
        return control(this.process, "status", flags);
      },
    }),
    start: buildCommand({
      docs: {
        brief: m.kernelStart,
        customUsage: ["[--global-modules-dir DIR] [--json]"],
      },
      parameters: { flags: { ...common, globalModulesDir } },
      func(
        this: CommandContext,
        flags: Common & { globalModulesDir?: string },
      ) {
        return control(this.process, "start", flags);
      },
    }),
    stop: buildCommand({
      docs: { brief: m.kernelStop },
      parameters: { flags: { ...common, force } },
      func(this: CommandContext, flags: Common & { force: boolean }) {
        return control(this.process, "stop", flags);
      },
    }),
    restart: buildCommand({
      docs: {
        brief: m.kernelRestart,
        customUsage: ["[--force] [--global-modules-dir DIR] [--json]"],
      },
      parameters: { flags: { ...common, force, globalModulesDir } },
      func(
        this: CommandContext,
        flags: Common & { force: boolean; globalModulesDir?: string },
      ) {
        return control(this.process, "restart", flags);
      },
    }),
  },
});
