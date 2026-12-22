import {
  purposeSchema,
  agentPurposeSchema,
  suggestedEffortSchema,
} from "../exec/agent.ts";
import { z } from "zod";
import { workflowStepNameSchema } from "../exec/workflow/definition.ts";
import { toolNameSchema } from "../tools/definition.ts";
import {
  entryIdSchema,
  exportNameSchema,
  loomManifestSchema,
  singleEntryId,
} from "./manifest.ts";
import { relativePathSchema } from "./output.ts";
import { packageIdentitySchema, packageVersionSchema } from "./package.ts";
import { gt } from "semver";
import { skillMetadataSchema } from "./skills.ts";
import { inputDisplaySchema } from "./display.ts";

export const definitionKindSchema = z.enum(["code", "agent", "workflow"]);
export type DefinitionKind = z.infer<typeof definitionKindSchema>;

const compiledExportSchema = z.strictObject({
  module: relativePathSchema.refine(
    (value) => /\.(?:js|mjs)$/.test(value),
    "Expected a compiled .js or .mjs module",
  ),
  export: exportNameSchema,
});

export const compiledReferenceSchema = compiledExportSchema.extend({
  kind: definitionKindSchema,
});

export const compiledToolSchema = z.strictObject({
  name: toolNameSchema,
  parameters: z.object({ type: z.literal("object") }).catchall(z.json()),
});
export type CompiledTool = z.infer<typeof compiledToolSchema>;

export const compiledToolsSchema = z.strictObject({
  entry: z.array(compiledToolSchema).optional(),
  steps: z.record(z.string(), z.array(compiledToolSchema)).optional(),
});

export const modelPurposeSchema = purposeSchema;
export const recordedPurposeSchema = z.enum([
  ...agentPurposeSchema.options,
  "thinkingLow",
  "thinkingMedium",
  "thinkingHigh",
]);
export type RecordedModelPurpose = z.infer<typeof recordedPurposeSchema>;
export type ModelPurpose = z.infer<typeof modelPurposeSchema>;

export const compiledAgentSchema = z.strictObject({
  ask: z.literal(true).optional(),
  modelPurpose: recordedPurposeSchema,
  suggestion: z
    .strictObject({
      source: z.enum(["agent", "step"]),
      value: suggestedEffortSchema,
    })
    .optional(),
});
export type CompiledAgent = z.infer<typeof compiledAgentSchema>;

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const artifactFileSchema = z.strictObject({
  path: relativePathSchema.refine(
    (path) =>
      path !== "loom.json" &&
      path
        .split("/")
        .every((part) => part && part !== "." && part !== "node_modules"),
    "Expected a normalized artifact file path",
  ),
  sha256: digest,
});

export const compiledInputSchema = z.strictObject({
  kind: z.enum(["default", "custom"]),
  schema: z.record(z.string(), z.json()).optional(),
  display: inputDisplaySchema.optional(),
});
export const artifactSchema = z.strictObject({
  formatVersion: z.union([z.literal(1), z.literal(2)]),
  buildId: digest,
  files: z
    .array(artifactFileSchema)
    .refine(
      (files) =>
        files.some(({ path }) => path === "package.json") &&
        files.every(({ path }, index) => path > (files[index - 1]?.path ?? "")),
      "Expected a sorted, unique inventory including package.json",
    ),
  definition: z
    .strictObject({
      input: compiledInputSchema,
      toEntryOutput: z.literal(true).optional(),
      requiredModels: z.array(recordedPurposeSchema),
      entryAgent: compiledAgentSchema.optional(),
      steps: z
        .array(
          z.strictObject({
            name: workflowStepNameSchema,
            kind: z.enum(["code", "agent", "ask"]),
            agent: compiledAgentSchema.optional(),
            next: z.record(z.string().min(1), z.string().min(1)).optional(),
          }),
        )
        .min(1)
        .optional(),
    })
    .refine(({ entryAgent, steps, requiredModels }) => {
      if (entryAgent)
        return (
          !steps &&
          entryAgent.suggestion?.source !== "step" &&
          requiredModels.length === 1 &&
          requiredModels[0] === entryAgent.modelPurpose
        );
      if (!steps?.some((step) => step.agent)) return true;
      const purposes = new Set<RecordedModelPurpose>();
      for (const step of steps) {
        if ((step.kind === "agent") !== !!step.agent) return false;
        if (step.agent) purposes.add(step.agent.modelPurpose);
      }
      return (
        requiredModels.length === purposes.size &&
        [...purposes].every(
          (purpose, index) => requiredModels[index] === purpose,
        )
      );
    }, "Agent metadata must match the entry, steps and required model purposes"),
});
export type LoomArtifact = z.infer<typeof artifactSchema>;

const shared = loomManifestSchema.shape;
export const unsealedLoomSchema = z.strictObject({
  schemaVersion: shared.schemaVersion,
  name: shared.name,
  description: shared.description,
  usage: shared.usage,
  requireWorkDir: shared.requireWorkDir,
  permissions: shared.permissions,
  fileOperations: z
    .array(
      z.strictObject({
        action: z.enum(["write", "mkdir", "remove"]),
        path: relativePathSchema,
        kind: z.enum(["file", "directory", "path"]),
      }),
    )
    .optional(),
  output: shared.output,
  resources: shared.resources,
  package: packageIdentitySchema,
  entry: compiledReferenceSchema,
  agent: compiledReferenceSchema
    .extend({ kind: z.literal("agent") })
    .optional(),
  inputSchema: compiledExportSchema
    .extend({ property: z.literal("inputSchema").optional() })
    .optional(),
  fromEntryInput: compiledExportSchema.optional(),
  migrations: z.record(packageVersionSchema, compiledExportSchema).optional(),
  tools: compiledToolsSchema.optional(),
  skills: z
    .array(
      z.strictObject({
        path: relativePathSchema,
        metadata: skillMetadataSchema,
      }),
    )
    .default([]),
});

export function requiresFormat2(definition: LoomArtifact["definition"]) {
  return (
    definition.entryAgent?.ask ||
    definition.steps?.some((step) => step.kind === "ask" || step.agent?.ask)
  );
}

const singleLoomSchema = unsealedLoomSchema
  .extend({
    artifact: artifactSchema,
  })
  .refine(
    ({ schemaVersion, artifact, migrations }) =>
      schemaVersion === "0.7"
        ? artifact.formatVersion === 2
        : artifact.formatVersion === 1 &&
          !migrations &&
          !requiresFormat2(artifact.definition),
    "Expected Artifact Format 1 for schema 0.6 or Format 2 for schema 0.7",
  );

const compiledEntrySchema = unsealedLoomSchema
  .pick({
    name: true,
    description: true,
    entry: true,
    output: true,
    tools: true,
    inputSchema: true,
    fromEntryInput: true,
  })
  .extend({
    name: shared.name.optional(),
    definition: artifactSchema.shape.definition,
  })
  .refine(({ entry, inputSchema, output, definition }) => {
    const { entryAgent, steps, input, requiredModels } = definition;
    return (
      (input.kind === "custom") === !!inputSchema &&
      (entry.kind === "agent") === !!entryAgent &&
      (entry.kind === "workflow") === !!steps &&
      (entry.kind === "code" || !Object.keys(output).length) &&
      (steps ?? []).every((step) => (step.kind === "agent") === !!step.agent) &&
      (entryAgent ||
        steps?.some((step) => step.agent) ||
        !requiredModels.length)
    );
  }, "Entry metadata must match the selected component");
export type CompiledEntry = z.infer<typeof compiledEntrySchema>;

const namedLoomSchema = unsealedLoomSchema
  .omit({
    entry: true,
    inputSchema: true,
    fromEntryInput: true,
    tools: true,
    output: true,
  })
  .extend({
    schemaVersion: z.literal("0.7"),
    entries: z
      .record(entryIdSchema, compiledEntrySchema)
      .refine((entries) => Object.keys(entries).length > 0),
    artifact: artifactSchema
      .pick({ buildId: true, files: true })
      .extend({ formatVersion: z.literal(3) }),
  });

export const compiledLoomSchema = z
  .union([singleLoomSchema, namedLoomSchema])
  .superRefine((manifest, context) => {
    if (!packageVersionSchema.safeParse(manifest.package.version).success)
      return;
    for (const [version, reference] of Object.entries(
      manifest.migrations ?? {},
    )) {
      if (!packageVersionSchema.safeParse(version).success) continue;
      if (gt(version, manifest.package.version))
        context.addIssue({
          code: "custom",
          path: ["migrations", version],
          message: "Migration version exceeds package version",
        });
      if (
        !manifest.artifact.files.some(
          (file) => file.path === reference.module.replace(/^\.\//, ""),
        )
      )
        context.addIssue({
          code: "custom",
          path: ["migrations", version],
          message: "Missing migration module in artifact inventory",
        });
    }
  });

export type CompiledReference = z.infer<typeof compiledReferenceSchema>;
export type CompiledExport = z.infer<typeof compiledExportSchema>;
export type CompiledLoom = z.infer<typeof compiledLoomSchema>;

export function compiledEntries(
  manifest: CompiledLoom,
): Record<string, CompiledEntry> {
  if ("entries" in manifest) return manifest.entries;
  const { entry, output, tools, inputSchema, fromEntryInput, artifact } =
    manifest;
  return {
    [singleEntryId]: {
      entry,
      output,
      tools,
      inputSchema,
      fromEntryInput,
      definition: artifact.definition,
    },
  };
}

type UnsignedManifest<T extends CompiledLoom = CompiledLoom> =
  T extends CompiledLoom
    ? Omit<T, "artifact"> & {
        artifact: Omit<T["artifact"], "buildId">;
      }
    : never;

export function artifactIdentity(
  manifest: CompiledLoom | UnsignedManifest,
): string {
  // Hash the manifest in place of the self-referential loom.json file.
  const artifact = { ...manifest.artifact, buildId: undefined };
  return JSON.stringify({ ...manifest, artifact }, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}
