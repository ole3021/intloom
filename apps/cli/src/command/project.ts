import type { KernelClient } from "@intloom/kernel/client";
import type { KernelOperations } from "@intloom/kernel/protocol";
import { entryLabel } from "../operations/entries.ts";
import { isPathTarget } from "../selection.ts";
import {
  buildCommand,
  buildRouteMap,
  type CommandContext,
} from "@stricli/core";
import { clientFor } from "./client.ts";
import { effortText } from "./effort.ts";
import { installedName, operationLines, requirements } from "./looms.ts";
import { messages as m } from "./messages.ts";
import {
  argument,
  cliName,
  type Common,
  common,
  flag,
  path,
  project,
} from "./options.ts";
import { canPrompt, loadPrompts, PromptCancelled } from "./prompts.ts";
import { perform, report, UsageError } from "./receipt.ts";

type Flags = Common & { project?: string };
const flags = { ...common, project };

export function projectInit(command: "init" | "project init") {
  return buildCommand({
    docs: { brief: `${m.projectInit} ${m.loomInitHint({ name: cliName })}` },
    parameters: {
      flags,
      positional: {
        kind: "tuple",
        parameters: [
          { ...argument("DIR", m.projectDir, path), optional: true },
        ],
      },
    },
    func(this: CommandContext, flags: Flags, dir?: string) {
      return perform(this.process, command, flags, async (signal) => {
        if (dir && flags.project) throw new UsageError((t) => t.duplicateRoot);
        const projectDir = dir ?? flags.project ?? process.cwd();
        const client = await clientFor(flags, signal);
        const result = await client.call(
          "project",
          { action: "init", projectDir },
          signal,
        );
        return report({ ...flags, mark: "done" }, command, result, () => [
          `${m.projectResult[result.status]}  ${result.projectDir}`,
        ]);
      });
    },
  });
}

async function loomStatus(
  client: KernelClient,
  name: string,
  projectDir: string,
  signal: AbortSignal,
) {
  const resolve = (entryId?: string) =>
    client.call("resolveLoom", { name, projectDir, entryId }, signal);
  const info = await resolve();
  const sharedReady =
    !info.existingPaths?.length &&
    (!info.store || info.store.status === "ready");
  const entries = [];
  for (const entry of info.entries ?? []) {
    // Kernel plans reasoning effort only for a selected entry.
    const preview =
      info.entryId === entry.entryId
        ? info
        : entry.requiredPurposes.length
          ? await resolve(entry.entryId)
          : undefined;
    const missingPurposes = preview?.missingPurposes ?? [];
    const effortPlan = preview?.effortPlan ?? [];
    entries.push({
      ...entry,
      missingPurposes,
      effortPlan,
      ready:
        sharedReady &&
        !missingPurposes.length &&
        !effortPlan.some((row) => row.issue),
    });
  }
  const ready = entries.length
    ? entries.every((item) => item.ready)
    : sharedReady &&
      !info.missingPurposes.length &&
      !info.effortPlan?.some((row) => row.issue);
  const readiness = ready
    ? "ready"
    : entries.some((item) => item.ready)
      ? "partial"
      : "unavailable";
  return { ready, readiness, info: { ...info, entries } };
}

function inspect(action: "list" | "status") {
  const command = `project ${action}`;
  return buildCommand({
    docs: { brief: action === "list" ? m.projectList : m.projectStatus },
    parameters: { flags },
    func(this: CommandContext, flags: Flags) {
      return perform(this.process, command, flags, async (signal) => {
        const client = await clientFor(flags, signal, "read");
        const result = await client.call(
          "project",
          { action: "status", projectDir: flags.project ?? process.cwd() },
          signal,
        );
        const { projectDir, config } = result;
        const entries = await client.call("listLooms", { projectDir }, signal);
        const lines = [`${m.project}  ${projectDir}`];
        const looms = [];
        let blocked = false;
        for (const entry of entries) {
          const name = entry.packageName;
          const range = config.looms[name];
          const label = range?.startsWith("file:")
            ? `${name}  ${range}`
            : `${name}@${range}`;
          if (entry.status === "unavailable") {
            blocked = true;
            lines.push(`${label}  ${m.unavailable}  ${entry.error.message}`);
            looms.push({
              ...entry,
              range,
              ...(action === "status" && {
                ready: false,
                readiness: "unavailable",
              }),
            });
            continue;
          }
          const installed = `${label}  ${entry.version}  ${entry.source}`;
          if (action === "list") {
            lines.push(installed);
            looms.push({ ...entry, range });
            continue;
          }
          try {
            const status = await loomStatus(client, name, projectDir, signal);
            blocked ||= !status.ready;
            looms.push({ ...entry, range, ...status });
            if (!flags.json) {
              const { info, ready, readiness } = status;
              const label = ready
                ? m.available
                : readiness === "partial"
                  ? m.partial
                  : m.unavailable;
              lines.push(
                `${installed}  ${label}`,
                ...(await requirements(info)).map((line) => `  ${line}`),
              );
              if (info.entries.length > 1 || info.defaultEntry) {
                for (const item of info.entries) {
                  lines.push(
                    `  ${entryLabel(item, info.defaultEntry)}  ${item.ready ? m.available : m.unavailable}`,
                  );
                  for (const row of item.effortPlan) {
                    if (row.issue || row.warning)
                      lines.push(`    ${effortText(row)}`);
                  }
                }
              }
              for (const purpose of info.requiredPurposes) {
                const binding = info.effectiveModels[purpose];
                if (!binding) continue;
                const { model, source, issue } = binding;
                const value =
                  "model" in model
                    ? `${model.type}/${model.instance}  ${model.model}`
                    : model.id;
                lines.push(`  ${purpose}  ${value}  (${m.effort[source]})`);
                if (issue) lines.push(`    ${issue}`);
              }
            }
          } catch (error) {
            const { LoomError } = await import("@intloom/kernel/protocol");
            if (!(error instanceof LoomError)) throw error;
            blocked = true;
            lines.push(`${installed}  ${m.unavailable}  ${error.message}`);
            looms.push({
              ...entry,
              range,
              ready: false,
              readiness: "unavailable",
              error: error.message,
            });
          }
        }
        if (!looms.length) lines.push(m.none);
        return report(
          flags,
          command,
          { projectDir, looms },
          () => lines,
          action === "status" && blocked ? 1 : 0,
        );
      });
    },
  });
}

const add = buildCommand({
  docs: { brief: m.projectAdd },
  parameters: {
    flags: { ...flags, confirm: flag(m.acceptPaths) },
    positional: {
      kind: "tuple",
      parameters: [argument("NAME[@RANGE]|DIR", m.projectAdd)],
    },
  },
  func(
    this: CommandContext,
    flags: Flags & { confirm: boolean },
    target: string,
  ) {
    const command = "project add";
    return perform(this.process, command, flags, async (signal) => {
      const projectDir = flags.project ?? process.cwd();
      const separator = target.lastIndexOf("@");
      const request: KernelOperations["project"]["input"] = {
        action: "add",
        projectDir,
        ...(isPathTarget(target)
          ? { directory: path(target) }
          : {
              name: await installedName(
                separator > 0 ? target.slice(0, separator) : target,
              ),
              ...(separator > 0 && { range: target.slice(separator + 1) }),
            }),
        confirm: flags.confirm,
      };
      const client = await clientFor(flags, signal);
      let result = await client.call("project", request, signal);
      const existing = new Set(result.existingPaths);
      const paths = operationLines(
        result.fileOperations?.filter((op) => existing.has(op.path)) ?? [],
      );
      if (result.status === "confirmation-required" && canPrompt(flags)) {
        const prompt = await loadPrompts("project add", signal);
        if (
          !(await prompt.one(
            [m.existingPaths, ...paths, m.confirmPaths].join("\n"),
            [
              { value: false, label: m.no },
              { value: true, label: m.yes },
            ],
          ))
        )
          throw new PromptCancelled();
        result = await client.call(
          "project",
          { ...request, confirm: true },
          signal,
        );
      }
      const pending = result.status === "confirmation-required";
      const { loom } = result;
      return report(
        { ...flags, mark: pending ? "waiting" : "done" },
        command,
        result,
        () => [
          `${m.projectResult[result.status]}  ${loom?.name ?? target}  ${result.projectDir}`,
          ...(loom
            ? [
                `${loom.name}@${loom.version}  ${loom.source}  ${loom.directory}`,
                `${m.buildId}  ${loom.buildId}`,
              ]
            : []),
          ...(pending ? paths : []),
        ],
        pending ? 1 : 0,
      );
    });
  },
});

const remove = buildCommand({
  docs: { brief: m.projectRemove },
  parameters: {
    flags,
    positional: {
      kind: "tuple",
      parameters: [argument("NAME", m.projectRemove)],
    },
  },
  func(this: CommandContext, flags: Flags, target: string) {
    return perform(this.process, "project remove", flags, async (signal) => {
      const name = await installedName(target);
      const client = await clientFor(flags, signal);
      const result = await client.call(
        "project",
        { action: "remove", name, projectDir: flags.project ?? process.cwd() },
        signal,
      );
      return report(
        { ...flags, mark: "done" },
        "project remove",
        result,
        () => [
          `${m.projectResult[result.status]}  ${name}  ${result.projectDir}`,
        ],
      );
    });
  },
});

export const projectCommands = buildRouteMap({
  docs: { brief: m.project },
  routes: {
    init: projectInit("project init"),
    add,
    remove,
    list: inspect("list"),
    status: inspect("status"),
  },
});
