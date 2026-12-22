import { resolve } from "node:path";
import type {
  EffectiveModels,
  KernelOperations,
  ModelSelection,
  SettingsScope,
} from "@intloom/kernel/protocol";
import type { CommandContext } from "@stricli/core";
import {
  buildCommand,
  buildRouteMap,
  type StricliProcess,
} from "@stricli/core";
import { readJsonInput } from "../input.ts";
import { clientFor } from "./client.ts";
import { savedEffort } from "./effort.ts";
import { CommandInputError } from "./errors.ts";
import { readSelection, requirements } from "./looms.ts";
import { messages as m } from "./messages.ts";
import {
  type Common,
  argument,
  common,
  flag,
  inputFile,
  option,
  project,
  providerInstance,
  providerType,
  workDir,
} from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";

function modelText(model: ModelSelection) {
  if ("model" in model) {
    const effort = model.options?.reasoningEffort;
    return [
      model.model,
      model.type,
      model.instance,
      `reasoningEffort=${effort === null ? "@service" : (effort ?? "@author")}`,
    ].join("  ");
  }
  const capabilities = Object.entries(model.capabilities ?? {}).map(
    ([key, value]) => `${key}=${value}`,
  );
  return [model.id, ...capabilities].join("  ");
}

type ScopeFlags = Common & {
  project?: string;
  loom?: string;
};
type Config = ScopeFlags & {
  effective?: boolean;
  workDir?: string;
  inputFile?: string;
  effort?: string;
  change?: Pick<KernelOperations["setModel"]["input"], "purpose" | "model">;
};
type Purpose = KernelOperations["setModel"]["input"]["purpose"];
const purposeArgument = {
  ...argument("PURPOSE", m.modelPurpose),
  async parse(input: string): Promise<Purpose> {
    const { purposeSchema } = await import("@intloom/loom-sdk/framework");
    const purpose = purposeSchema.safeParse(input);
    if (!purpose.success) throw new UsageError((t) => t.modelPurpose);
    return purpose.data;
  },
};
const scopes = {
  ...common,
  project,
  loom: option("TARGET", m.scopeLoom),
};
function settings(io: StricliProcess, flags: Config) {
  return perform(io, "config", flags, async (signal) => {
    if (flags.project && flags.loom && !flags.effective)
      throw new UsageError((t) => t.scopeError);
    if (flags.workDir && (!flags.effective || !flags.loom || flags.project))
      throw new UsageError((t) => t.workDirScopeError);
    let replacement:
      | KernelOperations["setSettings"]["input"]["settings"]
      | undefined;
    if (flags.inputFile !== undefined) {
      const input = await readJsonInput(
        undefined,
        flags.inputFile,
        process.stdin,
        signal,
      );
      const { loomSettingsSchema, modelSettingsSchema } = await import(
        "@intloom/kernel/protocol"
      );
      const parsed = (
        flags.loom ? loomSettingsSchema : modelSettingsSchema
      ).safeParse(input);
      if (!parsed.success) throw new CommandInputError((t) => t.settingsObject);
      replacement = parsed.data;
      if (typeof replacement.workDir === "string" && replacement.workDir)
        replacement.workDir = resolve(replacement.workDir);
    }
    const effort = flags.effort ? await savedEffort(flags.effort) : undefined;
    const target = flags.loom && (await readSelection(flags.loom, flags));
    const client = await clientFor(
      flags,
      signal,
      flags.change || replacement ? "auto" : "read",
    );
    const selected = target
      ? await client.call("resolveLoom", target, signal)
      : undefined;
    const scope: SettingsScope = flags.project
      ? { scope: "project", projectDir: flags.project }
      : selected
        ? { scope: "loom", loom: selected.loom }
        : { scope: "global" };
    const label = flags.project
      ? [m.project, flags.project, selected?.loom.name]
          .filter(Boolean)
          .join("  ")
      : selected
        ? `Loom  ${flags.loom}`
        : m.global;
    if (flags.change) {
      const { purpose, model: selectedModel } = flags.change;
      const model = selectedModel && { ...selectedModel, ...effort };
      return report(
        { ...flags, mark: "done" },
        "config",
        await client.call("setModel", { ...scope, purpose, model }, signal),
        () => [
          `${label}  ${purpose}  ${model ? m.modelSaved : m.modelCleared}`,
          ...(model ? [modelText(model)] : []),
        ],
      );
    } else if (replacement) {
      const change = Object.keys(replacement).length ? m.replaced : m.cleared;
      return report(
        { ...flags, mark: "done" },
        "config",
        await client.call(
          "setSettings",
          { ...scope, settings: replacement },
          signal,
        ),
        () => m.settingsChange({ label, change }),
      );
    } else if (flags.effective) {
      const models: EffectiveModels =
        selected?.effectiveModels ??
        (await client.call("effectiveSettings", scope, signal));
      const view = selected
        ? {
            loom: selected.loom,
            models,
            requiredPurposes: selected.requiredPurposes,
            ...(selected.effortPlan && { effortPlan: selected.effortPlan }),
            missingPurposes: selected.missingPurposes,
            workDir: selected.workDir,
          }
        : { models };
      const details =
        selected && !flags.json ? await requirements(selected) : [];
      return report(flags, "config", view, () => {
        const lines = [`${m.effectiveSettings}  ${label}`];
        const sources = {
          global: m.global,
          project: m.project,
          loom: "Loom",
          host: m.host,
        };
        for (const [purpose, { model, source, issue }] of Object.entries(
          models,
        )) {
          lines.push(`${purpose}  ${modelText(model)}  (${sources[source]})`);
          if (issue) lines.push(`  ${m.modelWarning}  ${issue}`);
        }
        if (lines.length === 1) lines.push(m.noEffective);
        lines.push(...details);
        return lines;
      });
    } else {
      const saved = await client.call("getSettings", scope, signal);
      return report(flags, "config", saved, () => {
        const lines = [`${m.savedSettings}  ${label}`];
        for (const [key, value] of Object.entries(saved)) {
          if (typeof value === "string") lines.push(`${m.workDir}  ${value}`);
          else if (value) lines.push(`${key}  ${modelText(value)}`);
        }
        if (lines.length === 1) lines.push(m.noSettings);
        return lines;
      });
    }
  });
}
export const config = buildRouteMap({
  docs: { brief: m.config },
  routes: {
    show: buildCommand({
      docs: {
        brief: m.configShow,
        customUsage: [
          "[--project DIR | --loom TARGET] [--json]",
          "--effective [--project DIR]",
          "--effective --loom TARGET [--work-dir DIR]",
          "--effective --loom NAME --project DIR",
        ],
      },
      parameters: {
        flags: {
          ...scopes,
          effective: flag(m.effective),
          workDir,
        },
      },
      func(
        this: CommandContext,
        flags: ScopeFlags & { effective: boolean; workDir?: string },
      ) {
        return settings(this.process, flags);
      },
    }),
    model: buildCommand({
      docs: { brief: m.configModel },
      parameters: {
        flags: { ...scopes, effort: option("LEVEL", m.modelEffort) },
        positional: {
          kind: "tuple",
          parameters: [
            purposeArgument,
            providerType,
            providerInstance,
            argument("MODEL", m.modelId),
          ],
        },
      },
      func(
        this: CommandContext,
        flags: ScopeFlags & { effort?: string },
        purpose: Purpose,
        type: string,
        instance: string,
        model: string,
      ) {
        return settings(this.process, {
          ...flags,
          change: {
            purpose,
            model: {
              type,
              instance,
              model,
            },
          },
        });
      },
    }),
    inherit: buildCommand({
      docs: { brief: m.configInherit },
      parameters: {
        flags: scopes,
        positional: { kind: "tuple", parameters: [purposeArgument] },
      },
      func(this: CommandContext, flags: ScopeFlags, purpose: Purpose) {
        return settings(this.process, {
          ...flags,
          change: { purpose, model: null },
        });
      },
    }),
    set: buildCommand({
      docs: {
        brief: m.configSet,
        customUsage: [
          "--input-file FILE [--project DIR | --loom TARGET]",
          "--input-file - [--json]",
        ],
      },
      parameters: {
        flags: {
          ...scopes,
          inputFile: {
            ...inputFile,
            optional: false,
            brief: m.settingsFile,
          },
        },
      },
      func(this: CommandContext, flags: ScopeFlags & { inputFile: string }) {
        return settings(this.process, flags);
      },
    }),
  },
});
