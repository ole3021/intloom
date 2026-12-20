import type {
  KernelOperations,
  WorkDirectoryChoice,
} from "@intloom/kernel/protocol";
import type { CommandContext } from "@stricli/core";
import { buildCommand, buildRouteMap } from "@stricli/core";
import { loomUpgradeHint } from "../i18n/common.ts";
import { command as english } from "../i18n/en/command.ts";
import { loomTarget } from "../selection.ts";
import { clientFor } from "./client.ts";
import {
  type EffortFlags,
  effortOptions,
  runEffort,
  effortText,
} from "./effort.ts";
import { describeInputs } from "./fields.ts";
import { messages as m } from "./messages.ts";
import {
  argument,
  type Common,
  cli,
  common,
  flag,
  globalModulesDir,
  project,
} from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";
import { action, type Line } from "./terminal.ts";
export async function installedName(input: string) {
  const { loomIdSchema } = await import("@intloom/loom-sdk/framework");
  if (!loomIdSchema.safeParse(input).success)
    throw new UsageError((t) => t.invalidInstalled);
  return input;
}
export async function readSelection(
  input: string,
  flags: { project?: string; workDir?: string },
) {
  const target = flags.project
    ? { name: await installedName(input) }
    : await loomTarget(input, process.cwd());
  if ("version" in target && target.version !== undefined)
    throw new UsageError((t) => t.lookupVersion);
  return {
    ...("directory" in target
      ? { directory: target.directory }
      : { name: target.name }),
    ...(flags.project && { projectDir: flags.project }),
    ...(flags.workDir && { workDir: flags.workDir }),
  };
}

function directoryText(workDir: WorkDirectoryChoice) {
  if (!("path" in workDir))
    return workDir.source === "run" ? m.perRun : m.workDirRequired;
  const sources = { request: m.specified, project: m.project, loom: "Loom" };
  return `${m.workDir}  ${workDir.path}  (${sources[workDir.source]})`;
}

export async function requirements(
  info: KernelOperations["loadLoom"]["result"],
) {
  const lines = [];
  if (info.requiredModels.length) {
    const { selectPurpose } = await import("@intloom/kernel/protocol");
    const purposes = info.requiredModels.map((name) => {
      const selected = selectPurpose(name, info.effectiveModels);
      return name === selected ? name : `${name} → ${selected}`;
    });
    lines.push(`${m.requiredModels}  ${purposes.join(m.listSep)}`);
  }
  if (info.missingModels.length)
    lines.push(`${m.missingModels}  ${info.missingModels.join(m.listSep)}`);
  if (info.effortPlan?.length) {
    lines.push(m.effort.preview);
    for (const entry of info.effortPlan) {
      lines.push(`  ${effortText(entry)}`);
      if (entry.choices?.length)
        lines.push(
          `    ${m.effort.supported}  ${entry.choices.join(m.listSep)}`,
        );
    }
  }
  lines.push(directoryText(info.workDir));
  return lines;
}

function projectArgs(flags: { project?: string }) {
  return flags.project ? ["--project", flags.project] : [];
}

export const loom = buildRouteMap({
  docs: { brief: m.loom },
  routes: {
    list: buildCommand({
      docs: {
        brief: m.loomList,
        customUsage: ["[--project DIR] [--json]"],
      },
      parameters: { flags: { ...common, project } },
      func(this: CommandContext, flags: Common & { project?: string }) {
        return perform(this.process, "loom list", flags, async (signal) => {
          const client = await clientFor(flags, signal);
          const entries = await client.call(
            "listLooms",
            flags.project ? { projectDir: flags.project } : {},
            signal,
          );
          return report(flags, "loom list", entries, () => {
            const scope = flags.project
              ? `${m.project}  ${flags.project}`
              : m.global;
            if (!entries.length)
              return `${scope}  ${flags.project ? m.noneEnabled : m.noneInstalled}`;
            const lines: Line[] = [
              `${scope}  ${m.loomCount({ count: entries.length })}`,
            ];
            for (const entry of entries) {
              if (entry.status === "unavailable") {
                const upgrade = loomUpgradeHint(
                  entry.error.details,
                  flags.dataDir,
                );
                if (upgrade) {
                  lines.push(upgrade.message, action(m.next, upgrade.command));
                  continue;
                }
                lines.push(
                  `${entry.packageName}  ${m.unavailable}  ${entry.error.message}`,
                );
                continue;
              }
              const usage =
                entry.usage === "project" ? m.project : m.standalone;
              lines.push(
                `${entry.packageName}@${entry.version}  ${usage}  ${entry.name}`,
              );
            }
            const example = entries.find(
              (entry) =>
                entry.status === "available" &&
                (flags.project || entry.usage === "standalone"),
            );
            if (example)
              lines.push(
                action(
                  m.example,
                  cli(
                    flags,
                    "run",
                    "--package",
                    example.packageName,
                    ...projectArgs(flags),
                  ),
                ),
              );
            return lines;
          });
        });
      },
    }),
    upgrade: buildCommand({
      docs: {
        brief: m.loomUpgrade,
        customUsage: ["<NAME> [--global-modules-dir DIR] [--json]"],
        fullDescription: m.upgradeOverview,
      },
      parameters: {
        flags: { ...common, globalModulesDir },
        positional: {
          kind: "tuple",
          parameters: [argument("NAME", m.upgradeTarget)],
        },
      },
      func(
        this: CommandContext,
        flags: Common & { globalModulesDir?: string },
        target: string,
      ) {
        return perform(this.process, "loom upgrade", flags, async (signal) => {
          const name = await installedName(target);
          const client = await clientFor(flags, signal);
          if (!client.info.supportsLoomUpgrade) {
            const { LoomError } = await import("@intloom/kernel/protocol");
            throw new LoomError("load", english.restartToUpgrade, {
              details: { reason: "upgrade-unsupported" },
              info: cli(flags, "kernel", "restart"),
            });
          }
          const result = await client.call("upgradeLoom", { name }, signal);
          return report(
            { ...flags, mark: "done" },
            "loom upgrade",
            result,
            () => [
              result.status === "upgraded"
                ? `${m.upgraded}  ${name}  ${result.previousVersion} → ${result.version}`
                : `${m.currentLoom}  ${name}@${result.version}`,
              action(m.next, cli(flags, "loom", "info", name)),
            ],
          );
        });
      },
    }),
    info: buildCommand({
      docs: {
        brief: m.loomInfo,
        customUsage: [
          "<TARGET> [--inputs] [--json]",
          "<TARGET> --effort low --step-effort review=high",
          "<PACKAGE> --project DIR [--json]",
        ],
      },
      parameters: {
        flags: {
          ...common,
          project,
          inputs: flag(m.onlyInputs),
          ...effortOptions,
        },
        positional: {
          kind: "tuple",
          parameters: [argument("TARGET", m.lookupTarget)],
        },
      },
      func(
        this: CommandContext,
        flags: Common & EffortFlags & { project?: string; inputs: boolean },
        target: string,
      ) {
        return perform(this.process, "loom info", flags, async (signal) => {
          const effort = await runEffort(flags);
          if (effort.reasoningEffort && flags.inputs)
            throw new UsageError((t) => t.effortInputsConflict);
          const selection = {
            ...(await readSelection(target, flags)),
            ...effort,
          };
          const client = await clientFor(flags, signal);
          const info = await client.call("loadLoom", selection, signal);
          const { loom, input, missingModels, workDir } = info;
          const details =
            flags.json || flags.inputs ? [] : await requirements(info);
          return report(
            flags,
            "loom info",
            flags.inputs ? { loom, input } : info,
            () => {
              const heading = `${loom.name}@${loom.version}  ${loom.source}`;
              const inputs = `${m.input}\n  ${describeInputs(info).replaceAll("\n", "\n  ")}`;
              if (flags.inputs) return `${heading}\n${inputs}`;
              const lines: Line[] = [heading, info.name];
              if (info.description) lines.push(info.description);
              lines.push(
                inputs,
                `${m.permissions}  ${info.permissions.join(m.listSep) || m.none}`,
              );
              lines.push(...details);
              const selected = target.startsWith("-") ? loom.directory : target;
              const next =
                missingModels.length || workDir.source === "required"
                  ? ["config", "show", "--effective", "--loom", selected]
                  : loom.source === "local-build"
                    ? ["run", selected]
                    : ["run", "--package", loom.name];
              if (next[0] === "run") {
                if (flags.effort) next.push("--effort", flags.effort);
                for (const step of flags.stepEffort ?? [])
                  next.push("--step-effort", step);
              }
              if (
                !info.effortPlan?.some((entry) => entry.issue) ||
                next[0] !== "run"
              )
                lines.push(
                  action(m.next, cli(flags, ...next, ...projectArgs(flags))),
                );
              return lines;
            },
          );
        });
      },
    }),
  },
});
