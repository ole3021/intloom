import { z } from "zod";
import type { JsonData } from "../json.ts";
import {
  toolDefinitionSchema,
  type CheckedTools,
  type ToolDefinition,
} from "../tools/definition.ts";
import { relativePathSchema } from "../loom/output.ts";
import type { AgentContext } from "./context.ts";
import type { DefinitionIssue } from "./types.ts";

export const agentCallSchema = z.strictObject({
  prompt: z.string(),
  instructions: z.string().optional(),
});

export type AgentInput = string | z.infer<typeof agentCallSchema>;
export const purposeSchema = z.enum(["default", "reasoning", "coding"]);
export const agentPurposeSchema = z.enum([
  ...purposeSchema.options,
  "reasoning_low",
  "reasoning_medium",
  "reasoning_high",
]);
export const suggestedEffortSchema = z.enum(["low", "medium", "high"]);
export type SuggestedEffort = z.infer<typeof suggestedEffortSchema>;
export const modelOptionsSchema = z.strictObject({
  reasoningEffort: suggestedEffortSchema,
});
export type ModelOptions = Readonly<z.infer<typeof modelOptionsSchema>>;
export const thinkingSchema = suggestedEffortSchema;

type AgentInstructions = (
  this: void,
  context: AgentContext,
) => string | Promise<string>;

export interface AgentDefinition<Result = unknown> {
  readonly kind: "agent";
  readonly instructions: string | AgentInstructions;
  readonly modelPurpose?: z.infer<typeof agentPurposeSchema>;
  readonly modelOptions?: ModelOptions;
  /** @deprecated Use modelPurpose. */
  readonly thinking?: z.infer<typeof thinkingSchema>;
  readonly tools?: readonly ToolDefinition[];
  readonly skills?: readonly string[];
  readonly resultSchema?: z.ZodType<Result>;
}

export const agentDefinitionSchema = z
  .strictObject({
    kind: z.literal("agent"),
    instructions: z.union([
      z.string().trim().min(1),
      z.custom<AgentInstructions>(
        (value) => typeof value === "function",
        "Expected instructions text or a function",
      ),
    ]),
    modelPurpose: agentPurposeSchema.optional(),
    modelOptions: modelOptionsSchema.optional(),
    thinking: thinkingSchema.optional(),
    tools: z
      .array(toolDefinitionSchema)
      .superRefine((tools, context) => {
        const names = new Set<string>();
        tools.forEach(({ name }, index) => {
          if (names.has(name))
            context.addIssue({
              code: "custom",
              path: [index, "name"],
              message: `Duplicate Agent tool name '${name}'`,
            });
          names.add(name);
        });
      })
      .optional(),
    skills: z.array(relativePathSchema).optional(),
    resultSchema: z.instanceof(z.ZodType).optional(),
  })
  .refine(
    (agent) => agent.modelPurpose === undefined || agent.thinking === undefined,
    "Use only modelPurpose or legacy thinking",
  );

export function agent<
  Result = string,
  const Tools extends readonly ToolDefinition[] = readonly ToolDefinition[],
>(
  definition: Omit<
    AgentDefinition<Result>,
    "kind" | "tools" | "resultSchema" | "modelPurpose"
  > & {
    readonly modelPurpose?: z.infer<typeof purposeSchema>;
    readonly tools?: Tools &
      (readonly ToolDefinition[] extends Tools
        ? readonly DefinitionIssue<"Keep tool types inferred. Use agent({...}) satisfies AgentDefinition<Result>.">[]
        : CheckedTools<Tools>);
    readonly resultSchema?: z.ZodType<Result> &
      ([Result] extends [JsonData<Result>] ? unknown : never);
  } & (string extends Result
      ? unknown
      : { readonly resultSchema: z.ZodType<Result> }),
): AgentDefinition<NoInfer<Result>> {
  return { ...definition, kind: "agent" };
}
