import type { z } from "zod";
import type { ReadonlyData } from "../../json.ts";
import type { LoomInput } from "../../loom/input.ts";
import type { ModelOptions } from "../agent.ts";
import type { AskInput, AskRequest, AskResult } from "../../tools/user.ts";
import type {
  Exec,
  ValidExec,
  KnownSchemas,
  OnlyKeys,
  AgentFields,
} from "../types.ts";
import type {
  Before,
  CheckedOutput,
  CheckedSchema,
  ValidRoutes,
  ValidStepResult,
  DirectInput,
  EffectiveInput,
  EffectiveOutput,
  Routes,
  Routed,
  Schema,
  Sequential,
  StepResult,
} from "./connections.ts";
import type {
  WorkflowDefinition,
  WorkflowNode,
  WorkflowView,
} from "./definition.ts";

type BoundaryKeys<T, K extends string> = K extends keyof T
  ? OnlyKeys<T[K], "schema" | "transform">
  : unknown;
type AgentStepInput<Options, In> = In extends z.ZodType
  ? z.output<In>
  : Options extends { input: { transform: (...args: never[]) => infer R } }
    ? Awaited<R>
    : never;

// Check keys after inference: an `exec?: never` here also removes contextual
// typing from inline code({ fn }) calls in the component overload.
type ExtraAskKeys<Options> =
  | Exclude<keyof Options, "ask" | "output" | "next">
  | (Options extends { output: infer Out }
      ? Exclude<keyof Out, "transform">
      : never);

export class WorkflowBuilder<
  Input,
  S extends Schema,
  Steps = Record<never, never>,
  Previous = unknown,
  Links = never,
  First = unknown,
  FirstAgent extends boolean = false,
> {
  constructor(
    private readonly schema: S,
    private readonly steps: readonly WorkflowNode[] = [],
  ) {}

  step<
    const Name extends string,
    const Options extends object,
    const Q extends AskRequest,
    const Next extends Routes = Record<never, never>,
    const Result = never,
  >(
    name: Name extends keyof Steps ? never : Name,
    options: {
      readonly ask:
        | (Q & AskRequest<Q>)
        | ((
            this: void,
            step: WorkflowView<Input, Steps>,
          ) => (Q & AskInput) | Promise<Q & AskInput>);
      readonly output?: {
        readonly transform: ((
          this: void,
          answer: AskResult<Q>,
          step: WorkflowView<Input, Steps>,
        ) => Result | Promise<Result>) &
          NoInfer<ValidStepResult<Result>> &
          ValidRoutes<NoInfer<Result>, Next>;
      };
      readonly next?: Next;
    } & Options &
      (ExtraAskKeys<Options> extends never ? unknown : never),
  ): WorkflowBuilder<
    Input,
    S,
    Steps & Record<Name, StepResult<Result, AskResult<Q>>>,
    Sequential<StepResult<Result, AskResult<Q>>>,
    Links | Routed<Result, Next>,
    First,
    FirstAgent
  >;
  step<
    const Name extends string,
    const Options extends object,
    E extends Exec<z.output<NonNullable<In>>>,
    In extends Schema = undefined,
    Out extends Schema = undefined,
    const Next extends Routes = Record<never, never>,
    const Result = never,
  >(
    name: Name extends keyof Steps ? never : Name,
    options: Options &
      OnlyKeys<Options, Exclude<keyof WorkflowNode, "name" | "ask">> & {
        readonly exec: E &
          ValidExec<E> &
          CheckedOutput<E, Out> &
          KnownSchemas<
            E,
            | (In extends undefined ? "inputSchema" : never)
            | (Out extends undefined ? "outputSchema" : never)
          > &
          AgentFields<E, AgentStepInput<Options, In>>;
        readonly modelOptions?: [E] extends [{ kind: "agent" }]
          ? ModelOptions
          : never;
        readonly input?: BoundaryKeys<Options, "input"> & {
          readonly schema?: In;
          readonly transform?: (
            this: void,
            value: ReadonlyData<Before<Name, Previous, Links>>,
            step: WorkflowView<Input, Steps>,
          ) =>
            | ReadonlyData<EffectiveInput<E, In>>
            | Promise<ReadonlyData<EffectiveInput<E, In>>>;
        };
        readonly output?: BoundaryKeys<Options, "output"> & {
          readonly schema?: Out & CheckedSchema<E, Out>;
          readonly transform?: ((
            this: void,
            value: EffectiveOutput<E, Out>,
            step: WorkflowView<Input, Steps>,
          ) => Result | Promise<Result>) &
            NoInfer<ValidStepResult<Result>> &
            ValidRoutes<NoInfer<Result>, Next>;
        };
        readonly next?: Next;
      } & (keyof Steps extends never
        ? unknown
        : [Before<Name, Previous, Links>] extends [DirectInput<E, In, Options>]
          ? unknown
          : { readonly input: { readonly transform: unknown } }),
  ): WorkflowBuilder<
    Input,
    S,
    Steps & Record<Name, StepResult<Result, EffectiveOutput<E, Out>>>,
    Sequential<StepResult<Result, EffectiveOutput<E, Out>>>,
    Links | Routed<Result, Next>,
    keyof Steps extends never ? DirectInput<E, In, Options> : First,
    keyof Steps extends never
      ? Options extends {
          input: { transform: unknown } | { schema: z.ZodType };
        }
        ? false
        : Extract<E, { kind: "agent" }> extends never
          ? false
          : true
      : FirstAgent
  >;
  step(name: string, options: Omit<WorkflowNode, "name">): unknown {
    return new WorkflowBuilder(this.schema, [
      ...this.steps,
      { ...options, name } as WorkflowNode,
    ]);
  }

  build(
    this: keyof Steps extends never
      ? never
      : WorkflowBuilder<Input, S, Steps, Previous, Links, First, FirstAgent>,
  ): WorkflowDefinition<Input, First, S, FirstAgent> {
    return {
      kind: "workflow",
      steps: this.steps,
      ...(this.schema && { inputSchema: this.schema }),
    };
  }
}

export function workflow<Input = LoomInput>(): WorkflowBuilder<
  Input,
  undefined
>;
export function workflow<S extends z.ZodType>(
  inputSchema: S,
): WorkflowBuilder<z.output<S>, S>;
export function workflow(inputSchema?: z.ZodType) {
  return new WorkflowBuilder(inputSchema);
}
