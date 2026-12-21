import { runEffortSchema, type EffortPlanEntry } from "../protocol/effort.ts";
import {
  absolutePathSchema,
  compiledLoomSchema,
  type DefinitionKind,
  loomIdSchema,
  packageIdentitySchema,
  type LoomArtifact,
  type LoomPermission,
  type LoomUsage,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import type { LoomErrorData } from "../errors.ts";
import type {
  EffectiveModels,
  RecordedModelPurpose,
  WorkDirectoryChoice,
} from "../settings.ts";

const bindingFields = {
  buildId: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  installationId: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  directory: absolutePathSchema,
  schemaVersion: compiledLoomSchema.shape.schemaVersion,
};

export const localLoomBindingSchema = packageIdentitySchema.extend({
  ...bindingFields,
  source: z.literal("local-build"),
});

export type LocalLoomBinding = z.infer<typeof localLoomBindingSchema>;

export const npmLoomBindingSchema = z.discriminatedUnion("source", [
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.literal("npm-project"),
    projectDir: absolutePathSchema,
  }),
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.literal("npm-global"),
    globalModulesDir: absolutePathSchema,
    projectDir: absolutePathSchema.optional(),
  }),
]);
export type NpmLoomBinding = z.infer<typeof npmLoomBindingSchema>;

// History describes the package that ran, including versions no longer executable.
export const recordedPackageSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().min(1),
});
const recordedBinding = recordedPackageSchema.extend({
  schemaVersion: z.string().min(1),
  directory: absolutePathSchema,
  installationId: z.string().min(1).optional(),
  buildId: z.string().min(1).optional(),
});
export const recordedLoomSchema = z.discriminatedUnion("source", [
  recordedBinding.extend({ source: z.literal("installed") }),
  recordedBinding.extend({ source: z.literal("local-build") }),
  recordedBinding.extend({
    source: z.literal("npm-project"),
    projectDir: absolutePathSchema,
  }),
  recordedBinding.extend({
    source: z.literal("npm-global"),
    globalModulesDir: absolutePathSchema,
    projectDir: absolutePathSchema.optional(),
  }),
]);
export type LoomBinding = z.infer<typeof recordedLoomSchema>;

export const listLoomsSchema = z.strictObject({
  projectDir: z.string().min(1).optional(),
});
export const loadLoomSchema = listLoomsSchema.extend({
  name: loomIdSchema,
  workDir: z.string().min(1).optional(),
  reasoningEffort: runEffortSchema.optional(),
});
export const localSelectionSchema = z.strictObject({
  directory: z.string().min(1),
  workDir: z.string().min(1).optional(),
  reasoningEffort: runEffortSchema.optional(),
});
export const acquireLoomSchema = packageIdentitySchema
  .partial({
    version: true,
  })
  .extend({ reasoningEffort: runEffortSchema.optional() });
export type AcquireLoomInput = z.input<typeof acquireLoomSchema>;
export const upgradeLoomSchema = packageIdentitySchema.pick({ name: true });
export type UpgradeLoomInput = z.input<typeof upgradeLoomSchema>;
export const loomUpgradeSchema = packageIdentitySchema.extend({
  previousVersion: packageIdentitySchema.shape.version,
  status: z.enum(["upgraded", "current"]),
});
export type LoomUpgrade = z.infer<typeof loomUpgradeSchema>;
export type LocalLoomSelection = z.input<typeof localSelectionSchema>;
export type ListLoomsOptions = z.input<typeof listLoomsSchema>;
export type LoadLoomInput = z.input<typeof loadLoomSchema>;

export type LoomListEntry = { readonly packageName: string } & (
  | {
      readonly status: "available";
      readonly name: string;
      readonly description?: string;
      readonly version: string;
      readonly source: NpmLoomBinding["source"];
      readonly usage: LoomUsage;
    }
  | { readonly status: "unavailable"; readonly error: LoomErrorData }
);

export type LoomInputDescription = Readonly<
  LoomArtifact["definition"]["input"]
>;

interface LoomPreview {
  readonly name: string;
  readonly entryKind: DefinitionKind;
  readonly description?: string;
  readonly requireWorkDir: boolean;
  readonly permissions: readonly LoomPermission[];
  readonly input: LoomInputDescription;
  readonly requiredModels: readonly RecordedModelPurpose[];
  readonly missingModels: readonly RecordedModelPurpose[];
  readonly effortPlan?: EffortPlanEntry[];
  readonly effectiveModels: EffectiveModels;
  readonly workDir: WorkDirectoryChoice;
}

export interface LoadedLocalLoom extends LoomPreview {
  readonly loom: LocalLoomBinding;
}

export interface LoadedLoom extends LoomPreview {
  readonly loom: NpmLoomBinding;
  readonly usage: LoomUsage;
}
