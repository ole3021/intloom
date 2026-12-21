import type { KernelServiceInfo } from "@intloom/kernel/protocol";
import type { CommandContext } from "@stricli/core";
import {
  buildCommand,
  buildRouteMap,
  type StricliProcess,
} from "@stricli/core";
import { ServiceError } from "../i18n/common.ts";
import { clientFor, location } from "./client.ts";
import { messages as m } from "./messages.ts";
import {
  type Common,
  cli,
  common,
  force,
  globalModulesDir,
} from "./options.ts";
import { perform, report } from "./receipt.ts";
import { action } from "./terminal.ts";

type KernelFlags = Common & { force?: boolean; globalModulesDir?: string };
function readyText(info: KernelServiceInfo) {
  return `${m.ready}  ${info.kernelVersion}\n${m.instance}  ${info.instanceId}\n${m.dataDirLabel}  ${info.dataDir}\n${m.npmDirectory}  ${info.globalModulesDir ?? m.none}`;
}

function control(
  io: StricliProcess,
  operation: "status" | "stop" | "start" | "restart",
  flags: KernelFlags,
) {
  return perform(io, "kernel", flags, async (signal) => {
    const { probeKernel } = await import("@intloom/kernel/client");
    const previous =
      operation === "start"
        ? undefined
        : await probeKernel(location(flags), signal);
    if (operation === "status") {
      return report(
        flags,
        "kernel",
        previous
          ? { status: "ready", ...previous.info }
          : { status: "stopped" },
        () =>
          previous
            ? readyText(previous.info)
            : `${m.notStarted}  ${location(flags).dataDir ?? "~/.intloom"}`,
      );
    }
    if (operation === "restart" || operation === "stop") {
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
            `${m.stopped}  ${previous?.info.dataDir ?? location(flags).dataDir ?? "~/.intloom"}`,
        );
      }
    }
    signal.throwIfAborted();
    const modules = flags.globalModulesDir ?? previous?.info.globalModulesDir;
    const client = await clientFor(
      modules ? { ...flags, globalModulesDir: modules } : flags,
      signal,
    ).catch((error: unknown) => {
      if (operation === "restart" && previous)
        throw new ServiceError("restart", error);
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
