export { modelPurpose } from "@intloom/loom-sdk/framework";
import { isDeepStrictEqual } from "node:util";
import { requireProject } from "./installations/project.ts";
import { readConfig, writeConfig } from "./persistence/config.ts";
import type { ProviderStore } from "./providers/store.ts";
import { purposeSchema } from "@intloom/loom-sdk/framework";
import {
  modelRefSchema,
  type ModelRef,
  type Model,
  type ProviderConnection,
  type ProviderInfo,
} from "./providers/contracts.ts";
import { z } from "zod";
import { LoomError } from "./errors.ts";
import {
  localLoomBindingSchema,
  npmLoomBindingSchema,
  type LocalLoomBinding,
  type NpmLoomBinding,
  type LoomBinding,
} from "./installations/contracts.ts";
import {
  loomDataKey,
  resolveWorkDirectory,
  settingsFile,
  projectConfigFile,
} from "./paths.ts";

import {
  settingsScopeSchema,
  canonicalPurpose,
  selectPurpose,
  type LlmModel,
  type ModelSelection,
  modelSettingsSchema,
  loomSettingsSchema,
  type LoomSettings,
  type SettingsScope,
  type ModelSettings,
  type ModelPurpose,
  type RecordedModelPurpose,
  type EffectiveModels,
} from "./protocol/settings.ts";
export {
  modelSettingsSchema,
  settingsScopeSchema,
  type LlmModel,
  type ModelSettings,
  type ModelPurpose,
  type RecordedModelPurpose,
  type LoomSettings,
  type SettingsScope,
  type EffectiveModels,
  type WorkDirectoryChoice,
} from "./protocol/settings.ts";

type SelectedLoom = LocalLoomBinding | NpmLoomBinding;

export function scopeForLoom(loom: LoomBinding): SettingsScope {
  if ("projectDir" in loom && loom.projectDir)
    return { scope: "project", projectDir: loom.projectDir };
  return loom.source === "installed"
    ? { scope: "global" }
    : settingsScopeSchema.parse({ scope: "loom", loom });
}

export type ResolvedModel =
  | LlmModel
  | (Model & {
      connection: ProviderConnection;
      ref: ModelRef;
      catalogStatus?: ProviderInfo["catalogStatus"];
    });
export type ExecutionModels = Partial<
  Record<RecordedModelPurpose, ResolvedModel>
>;

export async function resolveSettings(
  settings: ServerSettings,
  scope: SettingsScope,
  providers: ProviderStore,
  host: ModelSettings = {},
  execute?: readonly RecordedModelPurpose[],
  deferEffort = false,
  recorded?: EffectiveModels,
) {
  const global = recorded ? {} : await settings.getGlobalSettings();
  let local: LoomSettings = {};
  if (!recorded && scope.scope === "project")
    local = await settings.getProjectSettings(scope.projectDir);
  if (!recorded && scope.scope === "loom")
    local = await settings.getLoomSettings(scope.loom);
  const models: ExecutionModels = {};
  const effectiveModels: EffectiveModels = { ...recorded };
  const mode = execute
    ? "execute"
    : scope.scope === "project"
      ? "check"
      : "list";
  const resolveModel = providers.createModelResolver(mode);
  const resolveProjectModel =
    scope.scope === "project"
      ? providers.createModelResolver(mode, scope.projectDir)
      : resolveModel;
  const winning = new Map<
    ReturnType<typeof canonicalPurpose>,
    {
      purpose: RecordedModelPurpose;
      model: ModelSelection;
      source: SettingsScope["scope"] | "host";
    }
  >();
  for (const [source, layer] of [
    ["global", global],
    [scope.scope, local],
    ["host", recorded ? {} : host],
  ] as const) {
    for (const purpose of modelSettingsSchema.keyof().options) {
      const model = layer[purpose];
      if (!model) continue;
      winning.set(canonicalPurpose(purpose), { purpose, model, source });
    }
  }
  for (const { purpose, model, source } of winning.values())
    effectiveModels[purpose] = { model, source };
  for (const requested of execute ?? modelSettingsSchema.keyof().options) {
    const purpose = selectPurpose(requested, effectiveModels);
    const binding = effectiveModels[purpose];
    if (!binding || binding.issue) continue;
    const key = canonicalPurpose(purpose);
    try {
      const { model } = binding;
      const resolved =
        models[key] ??
        ("model" in model
          ? await (binding.source === "project"
              ? resolveProjectModel
              : resolveModel)(model, deferEffort)
          : model);
      models[key] = resolved;
      models[canonicalPurpose(requested)] = resolved;
    } catch (error) {
      if (execute || !(error instanceof LoomError)) throw error;
      const status = error.details?.catalogStatus;
      effectiveModels[purpose] = {
        ...binding,
        issue: error.message,
        ...((status === "synced" || status === "stale") && {
          catalogStatus: status,
        }),
      };
    }
  }
  return { models, effectiveModels, workDir: local.workDir };
}

export function missingModelsError(missingModels: RecordedModelPurpose[]) {
  return new LoomError(
    "validation",
    `Missing model configuration: ${missingModels.join(", ")}`,
    {
      details: { missingModels },
      info: "Configure the listed model purposes for this Loom before running it.",
    },
  );
}

export interface ServerSettings {
  setModel(
    scope: SettingsScope,
    purpose: ModelPurpose,
    model: ModelRef | null,
  ): Promise<void>;
  getGlobalSettings(): Promise<ModelSettings>;
  setGlobalSettings(settings: ModelSettings): Promise<void>;
  getProjectSettings(projectDir: string): Promise<ModelSettings>;
  setProjectSettings(
    projectDir: string,
    settings: ModelSettings,
  ): Promise<void>;
  getLoomSettings(loom: SelectedLoom): Promise<LoomSettings>;
  setLoomSettings(loom: SelectedLoom, settings: LoomSettings): Promise<void>;
}

const globalFile = z.strictObject({
  schemaVersion: z.literal(1),
  models: modelSettingsSchema.optional(),
});
const localFile = globalFile.extend({ workDir: z.string().min(1).optional() });

export function serverSettings(
  dataDir: string,
  providers: ProviderStore,
  ensureOpen: () => void,
  legacy: (owner: string) => unknown,
  retire: (owner: string) => void,
): ServerSettings {
  function snapshot(scope: SettingsScope) {
    ensureOpen();
    if (scope.scope === "project") {
      const owner = `project:${scope.projectDir}`;
      const file = projectConfigFile(scope.projectDir);
      const { models, ...project } = requireProject(scope.projectDir);
      return {
        file,
        owner,
        header: project,
        settings: models ?? modelSettingsSchema.parse(legacy(owner) ?? {}),
      };
    }
    let key: string | undefined;
    if (scope.scope === "loom") {
      const loom = z
        .union([localLoomBindingSchema, npmLoomBindingSchema])
        .parse(scope.loom);
      if ("projectDir" in loom && loom.projectDir !== undefined)
        throw new LoomError(
          "validation",
          "A project Loom uses project settings",
        );
      key = loomDataKey(loom);
    }
    const owner = key ? `loom:${key}` : "global";
    const file = settingsFile(dataDir, key);
    const saved =
      scope.scope === "global"
        ? readConfig(file, globalFile)
        : readConfig(file, localFile);
    const settings: LoomSettings = saved
      ? {
          ...saved.models,
          ...("workDir" in saved &&
            typeof saved.workDir === "string" && { workDir: saved.workDir }),
        }
      : (scope.scope === "global"
          ? modelSettingsSchema
          : loomSettingsSchema
        ).parse(legacy(owner) ?? {});
    return { owner, file, header: { schemaVersion: 1 }, settings };
  }

  function write(current: ReturnType<typeof snapshot>, settings: LoomSettings) {
    const { workDir, ...models } = settings;
    writeConfig(current.file, {
      ...current.header,
      ...(Object.keys(models).length && { models }),
      ...(workDir && { workDir }),
    });
    retire(current.owner);
  }

  async function project(directory: string): Promise<SettingsScope> {
    return {
      scope: "project",
      projectDir: await resolveWorkDirectory(directory, dataDir),
    };
  }

  async function replace(scope: SettingsScope, next: LoomSettings) {
    const previous = snapshot(scope);
    const resolveModel = providers.createModelResolver(
      "list",
      scope.scope === "project" ? scope.projectDir : undefined,
    );
    const value: LoomSettings =
      scope.scope === "loom"
        ? loomSettingsSchema.parse(next)
        : modelSettingsSchema.parse(next);
    if (scope.scope === "loom" && next.workDir !== undefined)
      value.workDir = await resolveWorkDirectory(next.workDir, dataDir);
    for (const purpose of modelSettingsSchema.keyof().options) {
      const m = value[purpose];
      if (
        m &&
        "model" in m &&
        !isDeepStrictEqual(m, previous.settings[purpose])
      )
        await resolveModel(m);
    }
    if (!isDeepStrictEqual(previous, snapshot(scope)))
      throw new LoomError(
        "validation",
        "Settings changed. Reload and try again.",
      );
    write(previous, value);
  }
  const global = { scope: "global" } as const;
  return {
    async setModel(raw, requested, selection) {
      const target = settingsScopeSchema.parse(raw);
      const purpose = purposeSchema.parse(requested);
      const model = modelRefSchema.nullable().parse(selection);
      const scope =
        target.scope === "project" ? await project(target.projectDir) : target;
      if (model)
        await providers.createModelResolver(
          "list",
          scope.scope === "project" ? scope.projectDir : undefined,
        )(model);
      const current = snapshot(scope);
      const next = { ...current.settings };
      delete next[purpose];
      if (model) next[purpose] = model;
      write(current, next);
    },
    async getGlobalSettings() {
      return snapshot(global).settings;
    },
    async setGlobalSettings(settings) {
      await replace(global, settings);
    },
    async getLoomSettings(loom) {
      return snapshot({ scope: "loom", loom }).settings;
    },
    async setLoomSettings(loom, settings) {
      await replace({ scope: "loom", loom }, settings);
    },
    async getProjectSettings(directory) {
      return snapshot(await project(directory)).settings;
    },
    async setProjectSettings(directory, settings) {
      await replace(await project(directory), settings);
    },
  };
}
