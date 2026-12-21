import { z } from "zod";
import type { JsonValue, ReadonlyData } from "../../json.ts";
import {
  agentDefinitionSchema,
  modelOptionsSchema,
  type ModelOptions,
} from "../agent.ts";
import { codeDefinitionSchema } from "../code.ts";
import type { EntryAgent, EntryCode, Exec } from "../types.ts";
import {
  askRequestSchema,
  type AskInput,
  type AskRequest,
} from "../../tools/user.ts";

declare const workflowInput: unique symbol;
declare const firstInput: unique symbol;
declare const directAgent: unique symbol;

export const workflowStepNameSchema = z.string().regex(/^[^_\s](?:.*[^_\s])?$/);
const next = { next: z.string().min(1).optional() };
export const workflowStepResultSchema: z.ZodType<WorkflowStepResult> = z
  .union([
    z.strictObject({ ...next, data: z.json() }),
    z.strictObject({ ...next, error: z.json() }),
    z.strictObject(next),
  ])
  .transform((result) => {
    if (result.next === undefined) delete result.next;
    return result;
  });

export type WorkflowStepResult = StepResultShape<JsonValue>;
export type StepResultShape<Value> = { readonly next?: string | undefined } & (
  | { readonly data: Value; readonly error?: never }
  | { readonly error: Value; readonly data?: never }
  | { readonly data?: never; readonly error?: never }
);

export interface WorkflowView<Input, Steps> {
  readonly name: string;
  readonly previous?: { readonly name: string };
  readonly input: ReadonlyData<Input>;
  readonly steps: ReadonlyData<Partial<Steps>>;
}

interface Boundary {
  readonly schema?: z.ZodType | undefined;
  readonly transform?: (this: void, value: never, step: never) => unknown;
}

type AskFactory = (this: void, step: never) => AskInput | Promise<AskInput>;
export type WorkflowNode<Component = Exec> = {
  readonly name: string;
  readonly output?: Boundary;
  readonly next?: Readonly<Record<string, string>>;
} & (
  | {
      readonly exec: Component;
      readonly ask?: never;
      readonly modelOptions?: ModelOptions;
      readonly input?: Boundary;
    }
  | {
      readonly ask: AskRequest | AskFactory;
      readonly exec?: never;
      readonly modelOptions?: never;
      readonly input?: never;
    }
);

export interface WorkflowInputBoundary<
  in Input = never,
  in First = never,
  S extends z.ZodType | undefined = z.ZodType | undefined,
  FirstAgent extends boolean = boolean,
> {
  readonly kind: "workflow";
  readonly inputSchema?: S;
  readonly steps: readonly WorkflowNode<EntryCode | EntryAgent>[];
  readonly [workflowInput]?: (value: Input) => void;
  readonly [firstInput]?: (value: First) => void;
  readonly [directAgent]?: FirstAgent;
}

export interface WorkflowDefinition<
  in Input = never,
  in First = never,
  S extends z.ZodType | undefined = z.ZodType | undefined,
  FirstAgent extends boolean = boolean,
> extends WorkflowInputBoundary<Input, First, S, FirstAgent> {
  readonly steps: readonly WorkflowNode[];
}

const boundarySchema = z.strictObject({
  schema: z.instanceof(z.ZodType).optional(),
  transform: z
    .custom<NonNullable<Boundary["transform"]>>(
      (value) => typeof value === "function",
      "Expected a Step transform",
    )
    .optional(),
});

export const workflowDefinitionSchema = z
  .strictObject({
    kind: z.literal("workflow"),
    inputSchema: z.instanceof(z.ZodType).optional(),
    steps: z
      .array(
        z.strictObject({
          name: workflowStepNameSchema,
          exec: z
            .discriminatedUnion("kind", [
              codeDefinitionSchema,
              agentDefinitionSchema,
            ])
            .optional(),
          ask: z
            .union([
              askRequestSchema,
              z.custom<AskFactory>((value) => typeof value === "function"),
            ])
            .optional(),
          modelOptions: modelOptionsSchema.optional(),
          input: boundarySchema.optional(),
          output: boundarySchema.optional(),
          next: z.record(z.string().min(1), z.string().min(1)).optional(),
        }),
      )
      .min(1),
  })
  .superRefine(({ steps }, context) => {
    const positions = new Map<string, number>();
    for (const [index, step] of steps.entries()) {
      if (!!step.ask === !!step.exec)
        context.addIssue({
          code: "custom",
          path: ["steps", index],
          message: "Select exactly one of exec or ask for each Step",
        });
      if (step.ask && (step.input || step.output?.schema))
        context.addIssue({
          code: "custom",
          path: ["steps", index, "ask"],
          message:
            "An ask Step takes a question and an optional output transform",
        });
      if (step.modelOptions && step.exec?.kind !== "agent")
        context.addIssue({
          code: "custom",
          path: ["steps", index, "modelOptions"],
          message: "Only an Agent Step can suggest model options",
        });
      if (positions.has(step.name))
        context.addIssue({
          code: "custom",
          path: ["steps", index, "name"],
          message: `Duplicate step '${step.name}'`,
        });
      positions.set(step.name, index);
    }
    for (const [index, step] of steps.entries()) {
      for (const [route, destination] of Object.entries(step.next ?? {})) {
        if (destination === "_completed_") continue;
        if ((positions.get(destination) ?? -1) <= index)
          context.addIssue({
            code: "custom",
            path: ["steps", index, "next", route],
            message: `Target '${destination}' must name a later step in this Workflow`,
          });
      }
    }
  });
