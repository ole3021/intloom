import { runEffortSchema, type EffortPlanEntry } from "../protocol/effort.ts";
import {
  absolutePathSchema,
  unsealedLoomSchema,
  type CompiledEntry,
  type DefinitionKind,
  type CompiledLoom,
  loomIdSchema,
  packageIdentitySchema,
  type LoomPermission,
  type LoomUsage,
  type ModelPurpose,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import type { LoomErrorData } from "../errors.ts";
import type { EffectiveModels, WorkDirectoryChoice } from "../settings.ts";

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
  loomProtocol: unsealedLoomSchema.shape.loomProtocol,
};

export const localBuildBindingSchema = packageIdentitySchema.extend({
  ...bindingFields,
  source: z.literal("local-build"),
});

export type LocalBuildBinding = z.infer<typeof localBuildBindingSchema>;

export const namedLoomBindingSchema = z.discriminatedUnion("source", [
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.literal("managed"),
    importedFrom: absolutePathSchema.optional(),
  }),
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.enum(["npm-project", "project-file"]),
    projectDir: absolutePathSchema,
  }),
  packageIdentitySchema.extend({
    ...bindingFields,
    source: z.literal("npm-global"),
    globalModulesDir: absolutePathSchema,
    projectDir: absolutePathSchema.optional(),
  }),
]);
export type NamedLoomBinding = z.infer<typeof namedLoomBindingSchema>;
export type ManagedLoomBinding = Extract<
  NamedLoomBinding,
  { source: "managed" }
>;

// History describes the package that ran, including versions no longer executable.
export const recordedPackageSchema = z.strictObject({
  name: z.string().min(1),
  version: z.string().min(1),
});
const recordedBinding = recordedPackageSchema.extend({
  loomProtocol: z.string().min(1),
  directory: absolutePathSchema,
  installationId: z.string().min(1).optional(),
  buildId: z.string().min(1).optional(),
});
export const recordedLoomSchema = z.discriminatedUnion("source", [
  recordedBinding.extend({ source: z.literal("installed") }),
  recordedBinding.extend({
    source: z.literal("managed"),
    importedFrom: absolutePathSchema.optional(),
  }),
  recordedBinding.extend({ source: z.literal("local-build") }),
  recordedBinding.extend({
    source: z.enum(["npm-project", "project-file"]),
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
export const resolveLoomSchema = listLoomsSchema.extend({
  entryId: z.string().min(1).optional(),
  name: loomIdSchema,
  version: packageIdentitySchema.shape.version.optional(),
  workDir: z.string().min(1).optional(),
  reasoningEffort: runEffortSchema.optional(),
});
export const localSelectionSchema = z.strictObject({
  entryId: resolveLoomSchema.shape.entryId,
  inspectOnly: z.literal(true).optional(),
  directory: z.string().min(1),
  workDir: z.string().min(1).optional(),
  reasoningEffort: runEffortSchema.optional(),
});
export const acquireLoomSchema = packageIdentitySchema
  .partial({
    version: true,
  })
  .extend({
    entryId: resolveLoomSchema.shape.entryId,
    reasoningEffort: runEffortSchema.optional(),
  });
export type AcquireLoomInput = z.input<typeof acquireLoomSchema>;
export const upgradeLoomSchema = packageIdentitySchema.pick({ name: true });
export const installLoomSchema = acquireLoomSchema
  .omit({ reasoningEffort: true, entryId: true })
  .extend({
    fromGlobal: z.literal(true).optional(),
  });
export type InstallLoomInput = z.infer<typeof installLoomSchema>;
export const storeStatusSchema = z.strictObject({
  status: z.enum(["ready", "migration-required", "incompatible"]),
  applied: z.array(packageIdentitySchema.shape.version),
  declared: z.array(packageIdentitySchema.shape.version),
});
export type StoreStatus = z.infer<typeof storeStatusSchema>;
export const installationSchema = packageIdentitySchema.extend({
  default: z.boolean(),
  importedFrom: absolutePathSchema.optional(),
  store: storeStatusSchema,
  directory: absolutePathSchema,
  buildId: z.string().regex(/^[0-9a-f]{64}$/),
});
export type LoomInstallation = z.infer<typeof installationSchema>;
export const listInstallationsSchema = upgradeLoomSchema.partial();
export type UpgradeLoomInput = z.input<typeof upgradeLoomSchema>;
export const loomUpgradeSchema = packageIdentitySchema.extend({
  previousVersion: packageIdentitySchema.shape.version,
  status: z.enum(["upgraded", "current"]),
});
export type LoomUpgrade = z.infer<typeof loomUpgradeSchema>;
export type LocalLoomSelection = z.input<typeof localSelectionSchema>;
export type ListLoomsOptions = z.input<typeof listLoomsSchema>;
export type ResolveLoomInput = z.input<typeof resolveLoomSchema>;

export type LoomListEntry = { readonly packageName: string } & (
  | {
      readonly status: "available";
      readonly name: string;
      readonly description?: string;
      readonly version: string;
      readonly source: NamedLoomBinding["source"];
      readonly usage: LoomUsage;
    }
  | { readonly status: "unavailable"; readonly error: LoomErrorData }
);

export type LoomInputDescription = Readonly<
  CompiledEntry["definition"]["input"]
>;

export interface LoomEntryPreview {
  readonly entryId: string;
  readonly name?: string;
  readonly description?: string;
  readonly entryKind: DefinitionKind;
  readonly input: LoomInputDescription;
  readonly requiredPurposes: readonly ModelPurpose[];
  readonly steps?: CompiledEntry["definition"]["steps"];
  readonly result?: CompiledEntry["definition"]["result"];
  readonly output: CompiledEntry["output"];
}

interface LoomPreview {
  readonly fileOperations?: NonNullable<CompiledLoom["fileOperations"]>;
  readonly existingPaths?: string[];
  readonly store?: StoreStatus;
  readonly name: string;
  readonly entries?: readonly LoomEntryPreview[];
  readonly defaultEntry?: string;
  readonly entryId?: string;
  readonly entryKind?: DefinitionKind;
  readonly description?: string;
  readonly requireWorkDir: boolean;
  readonly permissions: readonly LoomPermission[];
  readonly input?: LoomInputDescription;
  readonly requiredPurposes: readonly ModelPurpose[];
  readonly missingPurposes: readonly ModelPurpose[];
  readonly effortPlan?: EffortPlanEntry[];
  readonly effectiveModels: EffectiveModels;
  readonly workDir: WorkDirectoryChoice;
}

export interface ResolvedLocalLoom extends LoomPreview {
  readonly loom: LocalBuildBinding;
  readonly usage?: "project";
}

export interface ResolvedLoom extends LoomPreview {
  readonly loom: NamedLoomBinding;
  readonly usage: LoomUsage;
}
