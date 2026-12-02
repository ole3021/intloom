import { z } from "zod";
import { LoomError } from "./errors.ts";
import {
  localLoomBindingSchema,
  npmLoomBindingSchema,
  type LocalLoomBinding,
  type NpmLoomBinding,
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
export type LoomSettings = z.infer<typeof loomSettingsSchema>;
type SelectedLoom = LocalLoomBinding | NpmLoomBinding;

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
