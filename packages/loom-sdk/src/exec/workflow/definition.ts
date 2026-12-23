import { z } from "zod";
import type { JsonValue, ReadonlyData } from "../../json.ts";
import {
  agentDefinitionSchema,
  modelOptionsSchema,
  type ModelOptions,
} from "../agent.ts";
import { codeDefinitionSchema } from "../code.ts";
import type { Exec } from "../types.ts";
import {
  askRequestSchema,
  type AskInput,
  type AskRequest,
} from "../../tools/user.ts";
import {
  checkWorkflowGraph,
  routeSchema,
  workflowStepNameSchema,
} from "./graph.ts";
import { workflowContractSchema } from "./schema.ts";

export interface WorkflowView<Input, Steps, Loop = undefined> {
  readonly name: string;
  readonly previous?: { readonly name: string };
  readonly input: ReadonlyData<Input>;
  readonly steps: ReadonlyData<Partial<Steps>>;
  readonly loop: ReadonlyData<Loop>;
}

export interface WorkflowDefinition<
  Input extends z.ZodType = z.ZodType,
  Output extends z.ZodType = z.ZodType,
> {
  readonly kind: "workflow";
  readonly inputSchema: Input;
  readonly outputSchema: Output;
  readonly steps: readonly WorkflowNode[];
}
export type WorkflowInput<W extends WorkflowDefinition> = z.input<
  W["inputSchema"]
>;
export type WorkflowOutput<W extends WorkflowDefinition> = z.output<
  W["outputSchema"]
>;

export interface QuestionDefinition<
  Q extends AskRequest = AskRequest,
  View = never,
> {
  readonly kind: "ask";
  readonly request: Q | ((this: void, step: View) => Q | Promise<Q>);
}
export type Component<View = never> =
  | Exec
  | WorkflowDefinition
  | QuestionDefinition<AskRequest, View>;
type Callback = (this: void, ...args: never[]) => unknown;
interface Boundary {
  readonly schema?: z.ZodType | undefined;
  readonly transform?: Callback | undefined;
}
const callback = z.custom<Callback>(
  (value) => typeof value === "function",
  "Expected a function",
);
const sync = callback.refine(
  (value) => Object.prototype.toString.call(value) === "[object Function]",
  "Expected a synchronous function",
);
const route = routeSchema(sync);
export interface WorkflowStep {
  readonly name: string;
  readonly label?: string | undefined;
  readonly component: Component;
  readonly input?: Boundary | undefined;
  readonly output?: Boundary | undefined;
  readonly modelOptions?: ModelOptions | undefined;
  readonly route?: z.infer<typeof route> | undefined;
}
export interface WorkflowMap {
  readonly kind: "map";
  readonly name: string;
  readonly label?: string | undefined;
  readonly transform: Callback;
}
export type WorkflowLoop = {
  readonly name: string;
  readonly label?: string | undefined;
  readonly steps: readonly WorkflowNode[];
} & (
  | {
      readonly kind: "forEach";
      readonly initial?: JsonValue | undefined;
      readonly map?: Callback | undefined;
      readonly reduce?: Callback | undefined;
    }
  | {
      readonly kind: "repeat";
      readonly max: number;
      readonly until: Callback;
      readonly onLimit?: string | undefined;
    }
);
export type WorkflowNode = WorkflowStep | WorkflowLoop | WorkflowMap;

const named = {
  name: workflowStepNameSchema,
  label: z.string().trim().min(1).optional(),
};
const boundary = z
  .strictObject({
    schema: z.instanceof(z.ZodType).optional(),
    transform: callback.optional(),
  })
  .refine(
    (value) => value.schema || value.transform,
    "Expected a schema or transform",
  );
const question = z.strictObject({
  kind: z.literal("ask"),
  request: z.union([
    askRequestSchema,
    z.custom<(step: never) => AskInput | Promise<AskInput>>(
      (value) => typeof value === "function",
    ),
  ]),
});
const body = z.array(z.lazy((): z.ZodType<WorkflowNode> => node)).min(1);
const definition = z
  .strictObject({
    kind: z.literal("workflow"),
    inputSchema: workflowContractSchema,
    outputSchema: workflowContractSchema,
    steps: body,
  })
  .superRefine(({ steps }, ctx) => checkWorkflowGraph(steps, ctx));
const step = z
  .strictObject({
    ...named,
    kind: z.undefined().optional(),
    component: z.discriminatedUnion("kind", [
      codeDefinitionSchema,
      agentDefinitionSchema,
      question,
      definition,
    ]),
    modelOptions: modelOptionsSchema.optional(),
    input: boundary.optional(),
    output: boundary.optional(),
    route: route.optional(),
  })
  .superRefine((node, ctx) => {
    if (node.modelOptions && node.component.kind !== "agent")
      ctx.addIssue({
        code: "custom",
        path: ["modelOptions"],
        message: "Only an Agent Step can suggest model options",
      });
    if (node.component.kind === "ask" && (node.input || node.output?.schema))
      ctx.addIssue({
        code: "custom",
        path: ["component"],
        message:
          "An ask Step uses its own answer schema and has no component input",
      });
  });
const node = z.discriminatedUnion("kind", [
  step,
  z.strictObject({ ...named, kind: z.literal("map"), transform: sync }),
  z
    .strictObject({
      ...named,
      kind: z.literal("forEach"),
      steps: body,
      initial: z.json().optional(),
      map: sync.optional(),
      reduce: sync.optional(),
    })
    .refine(
      (loop) => (loop.initial === undefined) === (loop.reduce === undefined),
      "Use initial and reduce together",
    ),
  z.strictObject({
    ...named,
    kind: z.literal("repeat"),
    steps: body,
    max: z.int().positive(),
    until: sync,
    onLimit: workflowStepNameSchema.optional(),
  }),
]) as z.ZodType<WorkflowNode>;

// Reject an active ancestor before recursive Zod parsing. Reusing a completed
// definition at a different call site is valid.
function recursive(value: unknown, active = new Set<unknown>()): boolean {
  if (
    !value ||
    typeof value !== "object" ||
    !("steps" in value) ||
    !Array.isArray(value.steps)
  )
    return false;
  if (active.has(value)) return true;
  active.add(value);
  for (const item of value.steps)
    if (
      item &&
      typeof item === "object" &&
      recursive(item.component ?? item, active)
    )
      return true;
  active.delete(value);
  return false;
}
export const workflowDefinitionSchema = z
  .unknown()
  .refine(
    (value) => !recursive(value),
    "Recursive Workflow calls are not supported",
  )
  .pipe(definition);
