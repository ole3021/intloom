import { z } from "zod";
import { skillMetadataSchema } from "../skills.ts";
import { toolNameSchema } from "../tools/definition.ts";
import { exportNameSchema, loomManifestSchema } from "./manifest.ts";
import { relativePathSchema } from "./output.ts";
import { packageIdentitySchema } from "./package.ts";
import type { AgentDefinition, AgentInput } from "../exec/agent.ts";
import type { CodeDefinition } from "../exec/code.ts";
import type { ExecInput, ExecOutput } from "../exec/types.ts";
import type { WorkflowDefinition } from "../exec/workflow.ts";
import type { JsonData, JsonResult } from "../json.ts";
import type { LoomInput } from "./input.ts";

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
  .omit({ entry: true, agent: true, inputSchema: true })
  .extend({
    package: packageIdentitySchema,
    entry: compiledReferenceSchema,
    agent: compiledReferenceSchema
      .extend({ kind: z.literal("agent") })
      .optional(),
    inputSchema: compiledExportSchema.optional(),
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

type CodeDefaultInput<E> = E extends { inputSchema: infer S extends z.ZodType }
  ? z.output<S> extends ExecInput<E>
    ? E
    : never
  : E;

type CodeResult<E> = E extends { outputSchema: infer S extends z.ZodType }
  ? ExecOutput<E> extends z.input<S>
    ? z.output<S> extends JsonResult<z.output<S>>
      ? E
      : never
    : never
  : E;

type AgentEntryInput<E, Input> = E extends {
  inputTrans: (input: infer Expected) => AgentInput;
}
  ? [Input] extends [Expected]
    ? E
    : never
  : E;

export type CheckedEntry<E, Input = LoomInput> = [Input] extends [
  JsonData<Input>,
]
  ? E extends CodeDefinition<never, unknown>
    ? [Input] extends [ExecInput<E>]
      ? ExecOutput<E> extends JsonResult<ExecOutput<E>>
        ? CodeDefaultInput<E> & CodeResult<E>
        : never
      : never
    : E extends AgentDefinition
      ? AgentEntryInput<E, Input>
      : E extends WorkflowDefinition<infer I>
        ? [Input] extends [I]
          ? E
          : never
        : never
  : never;
