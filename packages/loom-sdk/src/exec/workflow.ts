import { z } from "zod";
import type { JsonValue, ReadonlyData } from "../json.ts";
import type { LoomInput } from "../loom/input.ts";
import { agentDefinitionSchema } from "./agent.ts";
import { codeDefinitionSchema } from "./code.ts";
import type { Exec, ExecInput, ExecOutput, ValidExec } from "./types.ts";

declare const workflowInput: unique symbol;

export const workflowStepNameSchema = z.string().regex(/^[^_\s](?:.*[^_\s])?$/);
const next = { next: z.string().min(1).optional() };
export const workflowStepResultSchema: z.ZodType<WorkflowStepResult> = z.union([
  z.strictObject({ ...next, data: z.json() }),
  z.strictObject({ ...next, error: z.json() }),
  z.strictObject(next),
]);

export type WorkflowStepResult = { readonly next?: string | undefined } & (
  | { readonly data: JsonValue; readonly error?: never }
  | { readonly error: JsonValue; readonly data?: never }
  | { readonly data?: never; readonly error?: never }
);

export interface WorkflowView<Input, Steps> {
  readonly name: string;
  readonly previous?: { readonly name: string };
  readonly input: ReadonlyData<Input>;
  readonly steps: ReadonlyData<Partial<Steps>>;
}

interface Boundary {
  readonly schema?: z.ZodType;
  readonly transform?: (this: void, value: never, step: never) => unknown;
}

export interface WorkflowNode {
  readonly name: string;
  readonly exec: Exec;
  readonly input?: Boundary;
  readonly output?: Boundary;
  readonly next?: Readonly<Record<string, string>>;
}

export interface WorkflowDefinition<Input = unknown> {
  readonly kind: "workflow";
  readonly inputSchema?: z.ZodType;
  readonly steps: readonly WorkflowNode[];
  readonly [workflowInput]?: Input;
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
          exec: z.union([codeDefinitionSchema, agentDefinitionSchema]),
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

type Schema = z.ZodType | undefined;
type Before<S> = ReadonlyData<[keyof S] extends [never] ? unknown : S[keyof S]>;
type EffectiveInput<E, S> = S extends z.ZodType
  ? z.input<S>
  : E extends { inputSchema: infer Default extends z.ZodType }
    ? z.input<Default>
    : ExecInput<E>;
type EffectiveOutput<E, S> = S extends z.ZodType
  ? z.output<S>
  : E extends { outputSchema: infer Default extends z.ZodType }
    ? z.output<Default>
    : ExecOutput<E>;
type DefaultResult<T> = T extends void
  ? Record<never, never>
  : { readonly data: T };
type StepResult<T, Fallback> = [T] extends [never]
  ? DefaultResult<Fallback>
  : T extends void
    ? Record<never, never>
    : T;

type PublicInput<S extends Schema> = S extends z.ZodType
  ? z.output<S>
  : LoomInput;

class WorkflowBuilder<S extends Schema, Steps = Record<never, never>> {
  constructor(
    private readonly schema: S,
    private readonly steps: readonly WorkflowNode[] = [],
  ) {}

  step<
    const Name extends string,
    E extends Exec<z.output<NonNullable<In>>>,
    In extends Schema = undefined,
    Out extends Schema = undefined,
    Result extends WorkflowStepResult | undefined = never,
  >(
    name: Name extends keyof Steps ? never : Name,
    options: {
      readonly exec: E & ValidExec<E>;
      readonly input?: {
        readonly schema?: In;
        readonly transform?: (
          this: void,
          value: Before<Steps>,
          step: WorkflowView<PublicInput<S>, Steps>,
        ) =>
          | ReadonlyData<EffectiveInput<E, In>>
          | Promise<ReadonlyData<EffectiveInput<E, In>>>;
      };
      readonly output?: {
        readonly schema?: Out;
        readonly transform?: (
          this: void,
          value: EffectiveOutput<E, Out>,
          step: WorkflowView<PublicInput<S>, Steps>,
        ) => Result | Promise<Result>;
      };
      readonly next?: Readonly<Record<string, string>>;
    },
  ): WorkflowBuilder<
    S,
    Steps & Record<Name, StepResult<Result, EffectiveOutput<E, Out>>>
  > {
    return new WorkflowBuilder(this.schema, [
      ...this.steps,
      { ...options, name } as WorkflowNode,
    ]);
  }

  build(
    this: keyof Steps extends never ? never : WorkflowBuilder<S, Steps>,
  ): WorkflowDefinition<PublicInput<S>> {
    return {
      kind: "workflow",
      steps: this.steps,
      ...(this.schema && { inputSchema: this.schema }),
    };
  }
}

export function workflow(): WorkflowBuilder<undefined>;
export function workflow<S extends z.ZodType>(
  inputSchema: S,
): WorkflowBuilder<S>;
export function workflow(inputSchema?: z.ZodType) {
  return new WorkflowBuilder(inputSchema);
}
