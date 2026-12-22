import {
  purposeSchema,
  agentPurposeSchema,
  suggestedEffortSchema,
} from "../exec/agent.ts";
import { z } from "zod";
import {
  checkWorkflowGraph,
  routeSchema,
  walkWorkflow,
  workflowStepNameSchema,
} from "../exec/workflow/graph.ts";
import { toolNameSchema } from "../tools/definition.ts";
import {
  entryIdSchema,
  exportNameSchema,
  loomManifestSchema,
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
export const recordedPurposeSchema = agentPurposeSchema;
export type RecordedModelPurpose = z.infer<typeof recordedPurposeSchema>;
export type ModelPurpose = z.infer<typeof modelPurposeSchema>;

export const compiledAgentSchema = z.strictObject({
  resultRetries: z.int().min(0).max(5).optional(),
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
  formatVersion: z.literal(4),
  buildId: digest,
  files: z
    .array(artifactFileSchema)
    .refine(
      (files) =>
        files.some(({ path }) => path === "package.json") &&
        files.every(({ path }, index) => path > (files[index - 1]?.path ?? "")),
      "Expected a sorted, unique inventory including package.json",
    ),
});
export type LoomArtifact = z.infer<typeof artifactSchema>;
const named = {
  name: workflowStepNameSchema,
  label: z.string().min(1).optional(),
};
const mapping = {
  ...named,
  route: routeSchema(z.literal(true)).optional(),
  inputTransform: z.literal(true).optional(),
  outputTransform: z.literal(true).optional(),
};
const contract = z.strictObject({ schema: z.record(z.string(), z.json()) });
const child = z.strictObject({
  ...mapping,
  kind: z.literal("workflow"),
  input: contract,
  result: contract,
});
const each = z.strictObject({
  ...named,
  kind: z.literal("forEach"),
  map: z.boolean(),
  reduce: z.boolean(),
});
const repeat = z.strictObject({
  ...named,
  kind: z.literal("repeat"),
  max: z.int().positive(),
  onLimit: workflowStepNameSchema.optional(),
});
const leaf = z.discriminatedUnion("kind", [
  z.strictObject({
    ...mapping,
    kind: z.literal("agent"),
    agent: compiledAgentSchema,
  }),
  z.strictObject({ ...mapping, kind: z.literal("code") }),
  z
    .strictObject({ ...mapping, kind: z.literal("ask") })
    .omit({ inputTransform: true }),
  z.strictObject({ ...named, kind: z.literal("map") }),
]);
export type CompiledStep =
  | z.infer<typeof leaf>
  | (z.infer<typeof child | typeof each | typeof repeat> & {
      steps: CompiledStep[];
    });
const children = {
  steps: z
    .array(z.lazy((): z.ZodType<CompiledStep> => compiledStepSchema))
    .min(1),
};
const compiledStepSchema: z.ZodType<CompiledStep> = z.discriminatedUnion(
  "kind",
  [
    leaf,
    child.extend(children),
    each.extend(children),
    repeat.extend(children),
  ],
);
export const compiledDefinitionSchema = z
  .strictObject({
    input: compiledInputSchema,
    toEntryOutput: z.literal(true).optional(),
    requiredModels: z.array(recordedPurposeSchema),
    entryAgent: compiledAgentSchema.optional(),
    result: contract.optional(),
    steps: children.steps.optional(),
  })
  .superRefine(({ steps, input, result, toEntryOutput }, ctx) => {
    if (steps) checkWorkflowGraph(steps, ctx);
    if (!!steps !== !!result || (steps && (!input.schema || toEntryOutput)))
      ctx.addIssue({
        code: "custom",
        message: "A Workflow requires its own input and result schemas",
      });
  })
  .refine(({ entryAgent, steps, requiredModels }) => {
    if (entryAgent)
      return (
        !steps &&
        entryAgent.suggestion?.source !== "step" &&
        requiredModels.length === 1 &&
        requiredModels[0] === entryAgent.modelPurpose
      );
    if (!steps) return !requiredModels.length;
    const purposes = new Set<RecordedModelPurpose>();
    for (const { node } of walkWorkflow(steps)) {
      if (node.kind === "agent") purposes.add(node.agent.modelPurpose);
    }
    return (
      requiredModels.length === purposes.size &&
      [...purposes].every((purpose, index) => requiredModels[index] === purpose)
    );
  }, "Agent metadata must match the entry, steps and required model purposes");

const shared = loomManifestSchema.shape;
export const unsealedLoomSchema = z.strictObject({
  loomProtocol: shared.loomProtocol,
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
    definition: compiledDefinitionSchema,
  })
  .refine(({ entry, inputSchema, output, definition, fromEntryInput }) => {
    const { entryAgent, steps, input } = definition;
    return (
      (steps
        ? inputSchema?.module === entry.module &&
          inputSchema.export === entry.export
        : (input.kind === "custom") === !!inputSchema) &&
      (entry.kind === "agent") === !!entryAgent &&
      (entry.kind === "workflow") === !!steps &&
      (entry.kind === "code" || !Object.keys(output).length) &&
      (!steps || !fromEntryInput)
    );
  }, "Entry metadata must match the selected component");
export type CompiledEntry = z.infer<typeof compiledEntrySchema>;

export const compiledLoomSchema = unsealedLoomSchema
  .omit({
    entry: true,
    inputSchema: true,
    fromEntryInput: true,
    tools: true,
    output: true,
  })
  .extend({
    entries: z
      .record(entryIdSchema, compiledEntrySchema)
      .refine((entries) => Object.keys(entries).length > 0),
    artifact: artifactSchema,
  })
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
