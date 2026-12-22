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

export const workflowStepNameSchema = z
  .string()
  .regex(
    /^[^_\s[\]](?:[^[\]]*[^_\s[\]])?$/,
    "Use a nonempty name without brackets or leading/trailing underscores or spaces",
  );
export const endWorkflow = "[END_WORKFLOW]";
export const loopControls = ["[CONTINUE]", "[BREAK]"] as const;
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

export interface WorkflowView<Input, Steps, Loop = undefined> {
  readonly name: string;
  readonly previous?: { readonly name: string };
  readonly input: ReadonlyData<Input>;
  readonly steps: ReadonlyData<Partial<Steps>>;
  readonly loop: ReadonlyData<Loop>;
}

export const loopDescriptorSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("forEach"),
    name: workflowStepNameSchema,
    label: z.string().trim().min(1).optional(),
    start: z.int().nonnegative(),
    size: z.int().positive(),
    map: z.boolean(),
    reduce: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("repeat"),
    name: workflowStepNameSchema,
    label: z.string().trim().min(1).optional(),
    start: z.int().nonnegative(),
    size: z.int().positive(),
    max: z.int().positive(),
    onLimit: workflowStepNameSchema.optional(),
  }),
]);
const callback = z.custom<(...args: never[]) => unknown>(
  (value) =>
    typeof value === "function" &&
    Object.prototype.toString.call(value) === "[object Function]",
  "Expected a synchronous loop callback",
);
const loopSchema = z.discriminatedUnion("kind", [
  loopDescriptorSchema.options[0]
    .extend({
      initial: z.json().optional(),
      map: callback.optional(),
      reduce: callback.optional(),
    })
    .refine(
      (loop) => (loop.initial === undefined) === (loop.reduce === undefined),
      "Use initial and reduce together",
    ),
  loopDescriptorSchema.options[1].extend({ until: callback }),
]);
export type WorkflowLoop = z.infer<typeof loopSchema>;

type Graph = {
  steps: readonly Pick<WorkflowNode, "name" | "next">[];
  loop?:
    | (Pick<WorkflowLoop, "name" | "start" | "size"> & {
        onLimit?: string | undefined;
      })
    | undefined;
};

export function checkWorkflowGraph(
  { steps, loop }: Graph,
  context: z.RefinementCtx,
) {
  const positions = new Map<string, number>();
  const inside = (index: number) =>
    !!loop && index >= loop.start && index < loop.start + loop.size;
  for (const [index, step] of steps.entries()) {
    if (positions.has(step.name) || loop?.name === step.name)
      context.addIssue({
        code: "custom",
        path: ["steps", index, "name"],
        message: `Duplicate step '${step.name}'`,
      });
    positions.set(step.name, index);
  }
  if (loop) {
    if (loop.start + loop.size > steps.length)
      context.addIssue({
        code: "custom",
        path: ["loop"],
        message: "Loop body must contain existing Steps",
      });
    if (
      loop.onLimit &&
      (positions.get(loop.onLimit) ?? -1) < loop.start + loop.size
    )
      context.addIssue({
        code: "custom",
        path: ["loop", "onLimit"],
        message: "onLimit must name a Step after this loop",
      });
  }
  for (const [index, step] of steps.entries()) {
    for (const [route, destination] of Object.entries(step.next ?? {})) {
      if (
        destination === endWorkflow ||
        (inside(index) && loopControls.some((c) => c === destination))
      )
        continue;
      if (loop && destination === loop.name && index < loop.start) continue;
      const target = positions.get(destination) ?? -1;
      if (target <= index || inside(target) !== inside(index))
        context.addIssue({
          code: "custom",
          path: ["steps", index, "next", route],
          message: `Target '${destination}' must name a later step in this Workflow scope`,
        });
    }
  }
}

interface Boundary {
  readonly schema?: z.ZodType | undefined;
  readonly transform?: (this: void, value: never, step: never) => unknown;
}

type AskFactory = (this: void, step: never) => AskInput | Promise<AskInput>;
export type WorkflowNode<Component = Exec> = {
  readonly name: string;
  readonly label?: string | undefined;
  readonly simple?: true | undefined;
  readonly output?: Boundary;
  readonly next?: Readonly<Record<string, string>> | undefined;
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
  readonly loop?: WorkflowLoop;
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
    loop: loopSchema.optional(),
    inputSchema: z.instanceof(z.ZodType).optional(),
    steps: z
      .array(
        z.strictObject({
          name: workflowStepNameSchema,
          label: z.string().trim().min(1).optional(),
          simple: z.literal(true).optional(),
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
          next: z.record(workflowStepNameSchema, z.string().min(1)).optional(),
        }),
      )
      .min(1),
  })
  .superRefine(checkWorkflowGraph)
  .superRefine(({ steps }, context) => {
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
      if (step.simple && (step.input || step.next || step.output || step.ask))
        context.addIssue({
          code: "custom",
          path: ["steps", index],
          message:
            "Use the full Step form for transforms, questions and routes",
        });
    }
  });
