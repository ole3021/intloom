import type { AgentDefinition } from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { LoomError } from "./errors.ts";
import {
  localLoomBindingSchema,
  npmLoomBindingSchema,
  type LocalLoomBinding,
  type NpmLoomBinding,
  type LoomBinding,
} from "./installations/contracts.ts";
import { loomDataKey, resolveWorkDirectory } from "./paths.ts";

const llmModelSchema = z.strictObject({
  id: z.string().trim().min(1),
  capabilities: z
    .strictObject({
      json: z.boolean().optional(),
      tools: z.boolean().optional(),
      toolsWithJson: z.boolean().optional(),
    })
    .optional(),
});
export type LlmModel = z.infer<typeof llmModelSchema>;

export const modelSettingsSchema = z.strictObject({
  default: llmModelSchema.optional(),
  thinkingLow: llmModelSchema.optional(),
  thinkingMedium: llmModelSchema.optional(),
  thinkingHigh: llmModelSchema.optional(),
});
const loomSettingsSchema = modelSettingsSchema.extend({
  workDir: z.string().min(1).optional(),
});
export type ModelSettings = z.infer<typeof modelSettingsSchema>;
export type ModelPurpose = keyof ModelSettings;
export type LoomSettings = z.infer<typeof loomSettingsSchema>;
type SelectedLoom = LocalLoomBinding | NpmLoomBinding;
export const settingsScopeSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("global") }),
  z.strictObject({
    scope: z.literal("project"),
    projectDir: z.string().min(1),
  }),
  z.strictObject({
    scope: z.literal("loom"),
    loom: z.union([localLoomBindingSchema, npmLoomBindingSchema]),
  }),
]);
export type SettingsScope = z.infer<typeof settingsScopeSchema>;

export type EffectiveModels = Partial<
  Record<
    ModelPurpose,
    {
      readonly model: LlmModel;
      readonly source: SettingsScope["scope"] | "host";
    }
  >
>;
export type WorkDirectoryChoice =
  | { readonly source: "project" | "request" | "loom"; readonly path: string }
  | { readonly source: "required" | "run" };

export function scopeForLoom(loom: LoomBinding): SettingsScope {
  if ("projectDir" in loom && loom.projectDir)
    return { scope: "project", projectDir: loom.projectDir };
  return loom.source === "installed"
    ? { scope: "global" }
    : { scope: "loom", loom };
}

export async function resolveSettings(
  settings: ServerSettings,
  scope: SettingsScope,
  host: ModelSettings = {},
) {
  const global = await settings.getGlobalSettings();
  let local: LoomSettings = {};
  if (scope.scope === "project")
    local = await settings.getProjectSettings(scope.projectDir);
  if (scope.scope === "loom")
    local = await settings.getLoomSettings(scope.loom);
  const models: ModelSettings = {};
  const effectiveModels: EffectiveModels = {};
  for (const [source, layer] of [
    ["global", global],
    [scope.scope, local],
    ["host", host],
  ] as const) {
    for (const purpose of modelSettingsSchema.keyof().options) {
      const model = layer[purpose];
      if (model) {
        models[purpose] = model;
        effectiveModels[purpose] = { model, source };
      }
    }
  }
  return { models, effectiveModels, workDir: local.workDir };
}

const thinkingModels = {
  low: "thinkingLow",
  medium: "thinkingMedium",
  high: "thinkingHigh",
} as const;

export function modelPurpose(
  thinking: AgentDefinition["thinking"],
): ModelPurpose {
  return thinking === undefined ? "default" : thinkingModels[thinking];
}

export function missingModelsError(missingModels: ModelPurpose[]) {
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

export function serverSettings(
  dataDir: string,
  read: (owner: string) => LoomSettings,
  replace: (owner: string, value: LoomSettings) => void,
): ServerSettings {
  async function projectKey(directory: string) {
    return `project:${await resolveWorkDirectory(directory, dataDir)}`;
  }
  function loomKey(selection: SelectedLoom) {
    const loom = z
      .union([localLoomBindingSchema, npmLoomBindingSchema])
      .parse(selection);
    if ("projectDir" in loom && loom.projectDir !== undefined)
      throw new LoomError("validation", "A project Loom uses project settings");
    return `loom:${loomDataKey(loom)}`;
  }
  return {
    async getGlobalSettings() {
      return read("global");
    },
    async setGlobalSettings(settings) {
      replace("global", modelSettingsSchema.parse(settings));
    },
    async getProjectSettings(directory) {
      return read(await projectKey(directory));
    },
    async setProjectSettings(directory, settings) {
      replace(await projectKey(directory), modelSettingsSchema.parse(settings));
    },
    async getLoomSettings(loom) {
      return read(loomKey(loom));
    },
    async setLoomSettings(loom, settings) {
      const key = loomKey(loom);
      const value = loomSettingsSchema.parse(settings);
      if (value.workDir !== undefined)
        value.workDir = await resolveWorkDirectory(value.workDir, dataDir);
      replace(key, value);
    },
  };
}
