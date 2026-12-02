import { z } from "zod";
import { skillMetadataSchema } from "./skills.ts";
import { toolNameSchema } from "../tools/definition.ts";
import { exportNameSchema, loomManifestSchema } from "./manifest.ts";
import { relativePathSchema } from "./output.ts";
import { packageIdentitySchema } from "./package.ts";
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

export const compiledLoomSchema = loomManifestSchema
  .omit({ entry: true, agent: true, fromEntryInput: true })
  .extend({
    package: packageIdentitySchema,
    entry: compiledReferenceSchema,
    agent: compiledReferenceSchema
      .extend({ kind: z.literal("agent") })
      .optional(),
    inputSchema: compiledExportSchema
      .extend({ property: z.literal("inputSchema").optional() })
      .optional(),
    fromEntryInput: compiledExportSchema.optional(),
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

export type CompiledReference = z.infer<typeof compiledReferenceSchema>;
export type CompiledExport = z.infer<typeof compiledExportSchema>;
export type CompiledLoom = z.infer<typeof compiledLoomSchema>;
