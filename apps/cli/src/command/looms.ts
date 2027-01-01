import type {
  KernelOperations,
  LoomInstallation,
  WorkDirectoryChoice,
} from "@intloom/kernel/protocol";
import type { CommandContext } from "@stricli/core";
import { buildCommand, buildRouteMap } from "@stricli/core";
import { loomUpgradeHint } from "../i18n/common.ts";
import { command as english } from "../i18n/en/command.ts";
import { entryLabel, hasEntry } from "../operations/entries.ts";
import { loomTarget, packageTarget } from "../selection.ts";
import { clientFor } from "./client.ts";
import { sourceCommands } from "./developer.ts";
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
  entry,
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
  return {
    ...target,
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

export function operationLines(
  operations: NonNullable<
    KernelOperations["resolveLoom"]["result"]["fileOperations"]
  >,
) {
  return operations.map((op) => `  ${op.action}  ${op.kind}  ${op.path}`);
}

export async function requirements(
  info: KernelOperations["resolveLoom"]["result"],
) {
  const lines = [
    info.loom.directory,
    ...(info.loom.buildId ? [`${m.buildId}  ${info.loom.buildId}`] : []),
  ];
  if (info.fileOperations?.length)
    lines.push(m.projectPaths, ...operationLines(info.fileOperations));
  if (info.existingPaths?.length)
    lines.push(`${m.existingPaths}  ${info.existingPaths.join(m.listSep)}`);
  if (info.store)
    lines.push(
      `${m.store}  ${m.storeStatus[info.store.status]}  ${info.store.applied.join(" → ") || m.none}`,
    );
  if (info.requiredPurposes.length)
    lines.push(
      `${m.requiredPurposes}  ${info.requiredPurposes.join(m.listSep)}`,
    );
  if (info.missingPurposes.length)
    lines.push(`${m.missingPurposes}  ${info.missingPurposes.join(m.listSep)}`);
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
  lines.push(
    info.loom.source === "local-build" && info.usage === "project"
      ? m.projectPreview
      : directoryText(info.workDir),
  );
  return lines;
}

function projectArgs(flags: { project?: string }) {
  return flags.project ? ["--project", flags.project] : [];
}

function installationText(item: LoomInstallation) {
  return `${item.name}@${item.version}  ${item.default ? `${m.byDefault}  ` : ""}${m.store}: ${m.storeStatus[item.store.status]}`;
}

function manage(operation: "use" | "remove") {
  const command = `loom ${operation}`;
  return buildCommand({
    docs: {
      brief: operation === "use" ? m.loomUse : m.loomRemove,
      customUsage: ["<NAME@VERSION> [--json]"],
    },
    parameters: {
      flags: common,
      positional: {
        kind: "tuple",
        parameters: [argument("NAME@VERSION", m.exactVersion)],
      },
    },
    func(this: CommandContext, flags: Common, target: string) {
      return perform(this.process, command, flags, async (signal) => {
        const { name, version } = await packageTarget(target);
        if (!version) throw new UsageError((t) => t.exactVersion);
        const client = await clientFor(flags, signal);
        if (operation === "remove") {
          const receipt = await client.call(
            "removeLoom",
            { name, version },
            signal,
          );
          return report(
            { ...flags, mark: "done" },
            command,
            receipt,
            () => `${m.removedLoom}  ${name}@${version}`,
          );
        }
        const receipt = await client.call("useLoom", { name, version }, signal);
        return report({ ...flags, mark: "done" }, command, receipt, () => [
          installationText(receipt),
          action(m.next, cli(flags, "loom", "info", name)),
        ]);
      });
    },
  });
}

export const loom = buildRouteMap({
  docs: { brief: m.loom },
  routes: {
    ...sourceCommands,
    list: buildCommand({
      docs: {
        brief: m.loomList,
        customUsage: ["[--project DIR] [--json]"],
      },
      parameters: { flags: { ...common, project } },
      func(this: CommandContext, flags: Common & { project?: string }) {
        return perform(this.process, "loom list", flags, async (signal) => {
          const client = await clientFor(flags, signal, "read");
          const entries = await client.call(
            "listLooms",
            flags.project ? { projectDir: flags.project } : {},
            signal,
          );
          return report(flags, "loom list", entries, () => {
            const scope = flags.project
              ? `${m.project}  ${flags.project}`
              : m.standalone;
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
                entry.usage === "project" ? m.projectOnly : m.standalone;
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
    versions: buildCommand({
      docs: { brief: m.loomVersions, customUsage: ["[NAME] [--json]"] },
      parameters: {
        flags: common,
        positional: {
          kind: "tuple",
          parameters: [
            { ...argument("NAME", m.upgradeTarget), optional: true },
          ],
        },
      },
      func(this: CommandContext, flags: Common, target?: string) {
        return perform(this.process, "loom versions", flags, async (signal) => {
          const name = target && (await installedName(target));
          const client = await clientFor(flags, signal, "read");
          const items = await client.call(
            "listInstallations",
            name ? { name } : {},
            signal,
          );
          return report(flags, "loom versions", items, () =>
            items.length ? items.map(installationText) : m.noneInstalled,
          );
        });
      },
    }),
    install: buildCommand({
      docs: {
        brief: m.loomInstall,
        customUsage: [
          "<NAME[@VERSION]> [--from-global] [--global-modules-dir DIR] [--json]",
        ],
        fullDescription: m.installOverview,
      },
      parameters: {
        flags: { ...common, fromGlobal: flag(m.fromGlobal), globalModulesDir },
        positional: {
          kind: "tuple",
          parameters: [argument("TARGET", m.packageTarget)],
        },
      },
      func(
        this: CommandContext,
        flags: Common & { fromGlobal: boolean; globalModulesDir?: string },
        target: string,
      ) {
        return perform(this.process, "loom install", flags, async (signal) => {
          const identity = await packageTarget(target);
          const client = await clientFor(flags, signal);
          const receipt = await client.call(
            "installLoom",
            { ...identity, ...(flags.fromGlobal && { fromGlobal: true }) },
            signal,
          );
          return report(
            { ...flags, mark: "done" },
            "loom install",
            receipt,
            () => [
              installationText(receipt),
              receipt.directory,
              action(
                m.next,
                cli(
                  flags,
                  "loom",
                  "info",
                  `${receipt.name}@${receipt.version}`,
                ),
              ),
            ],
          );
        });
      },
    }),
    use: manage("use"),
    remove: manage("remove"),
    migrate: buildCommand({
      docs: {
        brief: m.loomMigrate,
        customUsage: ["<TARGET> [--project DIR] [--json]"],
        fullDescription: m.migrationOverview,
      },
      parameters: {
        flags: { ...common, project },
        positional: {
          kind: "tuple",
          parameters: [argument("TARGET", m.lookupTarget)],
        },
      },
      func(
        this: CommandContext,
        flags: Common & { project?: string },
        target: string,
      ) {
        return perform(this.process, "loom migrate", flags, async (signal) => {
          const selection = await readSelection(target, flags);
          const client = await clientFor(flags, signal);
          const { loom } = await client.call("resolveLoom", selection, signal);
          if (loom.source === "managed")
            throw new UsageError((t) => t.migrateManaged);
          const store = await client.call("migrateLoom", { loom }, signal);
          return report(
            { ...flags, mark: "done" },
            "loom migrate",
            store,
            () => [
              `${loom.name}@${loom.version}  ${m.store}: ${m.storeStatus[store.status]}`,
              store.applied.join(" → ") || m.none,
            ],
          );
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
          "<TARGET> [--entry ID] [--inputs] [--json]",
          "<TARGET> [--entry ID] --effort low --step-effort review=high",
          "<PACKAGE> --project DIR [--entry ID] [--json]",
        ],
      },
      parameters: {
        flags: {
          ...common,
          project,
          entry,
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
        flags: Common &
          EffortFlags & { project?: string; inputs: boolean; entry?: string },
        target: string,
      ) {
        return perform(this.process, "loom info", flags, async (signal) => {
          const effort = await runEffort(flags);
          if (effort.reasoningEffort && flags.inputs)
            throw new UsageError((t) => t.effortInputsConflict);
          const requested = await readSelection(target, flags);
          const selection = {
            ...requested,
            ...("directory" in requested && { inspectOnly: true as const }),
            ...(flags.entry && { entryId: flags.entry }),
            ...effort,
          };
          const client = await clientFor(flags, signal, "read");
          const info = await client.call("resolveLoom", selection, signal);
          const { loom, input, missingPurposes, workDir, defaultEntry } = info;
          const details =
            flags.json || flags.inputs ? [] : await requirements(info);
          return report(
            flags,
            "loom info",
            flags.inputs
              ? input
                ? {
                    loom,
                    input,
                    defaultEntry,
                    ...(info.entries && { entryId: info.entryId }),
                  }
                : {
                    loom,
                    defaultEntry,
                    entries: info.entries?.map(
                      ({ entryId, entryKind, input }) => ({
                        entryId,
                        entryKind,
                        input,
                      }),
                    ),
                  }
              : info,
            () => {
              const heading = `${m.binding}  ${loom.name}@${loom.version}  ${loom.source}`;
              const inputs = info.entries
                ? [
                    m.entries,
                    ...info.entries
                      .filter(
                        (item) =>
                          !info.entryId || info.entryId === item.entryId,
                      )
                      .flatMap((item) => [
                        `  ${entryLabel(item, defaultEntry)}  ${item.entryKind}`,
                        ...(item.description
                          ? [`    ${item.description}`]
                          : []),
                        ...(!flags.inputs && item.requiredPurposes.length
                          ? [
                              `    ${m.requiredPurposes}  ${item.requiredPurposes.join(m.listSep)}`,
                            ]
                          : []),
                        `    ${m.input}\n      ${describeInputs(item).replaceAll("\n", "\n      ")}`,
                      ]),
                  ].join("\n")
                : hasEntry(info)
                  ? `${m.input}\n  ${describeInputs(info).replaceAll("\n", "\n  ")}`
                  : "";
              if (flags.inputs) return `${heading}\n${inputs}`;
              const lines: Line[] = [heading, info.name];
              if (info.description) lines.push(info.description);
              lines.push(
                inputs,
                `${m.permissions}  ${info.permissions.join(m.listSep) || m.none}`,
              );
              lines.push(...details);
              const selected = target.startsWith("-") ? loom.directory : target;
              if (loom.source === "local-build" && info.usage === "project") {
                lines.push(
                  action(
                    m.next,
                    cli(
                      flags,
                      "project",
                      "add",
                      loom.directory,
                      "--project",
                      "PROJECT_DIR",
                    ),
                  ),
                );
                return lines;
              }
              if (info.store?.status === "migration-required") {
                lines.push(
                  action(
                    m.next,
                    loom.source === "managed"
                      ? cli(
                          flags,
                          "loom",
                          "use",
                          `${loom.name}@${loom.version}`,
                        )
                      : cli(
                          flags,
                          "loom",
                          "migrate",
                          selected,
                          ...projectArgs(flags),
                        ),
                  ),
                );
                return lines;
              }
              if (info.store?.status === "incompatible") {
                if (loom.source === "managed")
                  lines.push(
                    action(m.next, cli(flags, "loom", "versions", loom.name)),
                  );
                return lines;
              }
              if (
                !hasEntry(info) &&
                info.entries &&
                (!defaultEntry || missingPurposes.length)
              ) {
                lines.push(
                  action(
                    m.next,
                    cli(
                      flags,
                      "loom",
                      "info",
                      selected,
                      "--entry",
                      defaultEntry ?? "ID",
                      ...projectArgs(flags),
                    ),
                  ),
                );
                return lines;
              }
              const next = missingPurposes.length
                ? ["config", "show", "--effective", "--loom", selected]
                : loom.source === "local-build"
                  ? ["run", selected]
                  : [
                      "run",
                      "--package",
                      "version" in selection && selection.version
                        ? `${loom.name}@${loom.version}`
                        : loom.name,
                    ];
              if (next[0] === "run") {
                if (flags.entry) next.push("--entry", flags.entry);
                if (workDir.source === "required")
                  next.push("--work-dir", "DIR");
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
