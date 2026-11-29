import { z } from "zod";
import type { JsonData } from "../json.ts";
import type { LoomInput } from "../loom/input.ts";
import {
  toolDefinitionSchema,
  type CheckedTools,
  type ToolDefinition,
} from "../tools/definition.ts";
import { relativePathSchema } from "../loom/output.ts";
import type { AgentContext } from "./context.ts";

export const agentCallSchema = z.strictObject({
  prompt: z.string(),
  instructions: z.string().optional(),
});

export type AgentInput = string | z.infer<typeof agentCallSchema>;

export interface AgentDefinition<Result = unknown, Input = never> {
  readonly kind: "agent";
  readonly instructions:
    | string
    | ((context: AgentContext) => string | Promise<string>);
  readonly model?: string;
  readonly tools?: readonly ToolDefinition[];
  readonly skills?: readonly string[];
  readonly inputTrans?: (input: Input) => AgentInput;
  readonly resultSchema?: z.ZodType<Result>;
}

export const agentDefinitionSchema = z.strictObject({
  kind: z.literal("agent"),
  instructions: z.union([
    z.string().trim().min(1),
    z.custom<(context: AgentContext) => string | Promise<string>>(
      (value) => typeof value === "function",
      "Expected instructions text or a function",
    ),
  ]),
  model: z.string().trim().min(1).optional(),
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
  inputTrans: z
    .custom<(input: never) => AgentInput>(
      (value) => typeof value === "function",
      "Expected an Agent input transform",
    )
    .optional(),
  resultSchema: z.instanceof(z.ZodType).optional(),
});

type AgentOptions<
  Result,
  Tools extends readonly ToolDefinition[],
  Input,
> = Omit<AgentDefinition<Result, Input>, "kind" | "tools" | "resultSchema"> & {
  readonly tools?: Tools & CheckedTools<Tools>;
  readonly resultSchema?: z.ZodType<Result> &
    (Result extends JsonData<Result> ? unknown : never);
};

type AgentInputTransform<Input> = {
  readonly inputTrans: (input: Input) => AgentInput;
};

export function agent<
  Result = string,
  const Tools extends readonly ToolDefinition[] = readonly [],
  Input = LoomInput,
>(
  definition: AgentOptions<Result, Tools, Input> & AgentInputTransform<Input>,
): AgentDefinition<Result, Input> & AgentInputTransform<Input>;
export function agent<
  Result = string,
  const Tools extends readonly ToolDefinition[] = readonly [],
  Input = LoomInput,
>(
  definition: AgentOptions<Result, Tools, Input>,
): AgentDefinition<Result, Input>;
export function agent<Result, Tools extends readonly ToolDefinition[], Input>(
  definition: AgentOptions<Result, Tools, Input>,
): AgentDefinition<Result, Input> {
  return { ...definition, kind: "agent" };
}
