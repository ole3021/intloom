import type { z } from "zod";
import type { JsonData, ReadonlyData } from "../../json.ts";
import type { LoomInput } from "../../loom/input.ts";
import type { ModelOptions } from "../agent.ts";
import type { AskInput, AskRequest, AskResult } from "../../tools/user.ts";
import type {
  Exec,
  ValidExec,
  KnownSchemas,
  OnlyKeys,
  AgentFields,
  ExecOutput,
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
  WorkflowLoop,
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
  | Exclude<keyof Options, "ask" | "output" | "next" | "label">
  | (Options extends { output: infer Out }
      ? Exclude<keyof Out, "transform">
      : never);

type Data<T> = T extends { data: infer D } ? D : never;
type Business<T> = T extends { data: infer D }
  ? D
  : T extends { error: unknown }
    ? never
    : null;
type StartValue<Name, Previous, Links, Steps, Input> = keyof Steps extends never
  ? Input
  : Business<Before<Name, Previous, Links>>;
type Item<T> = T extends readonly (infer V)[] ? V : never;
type LoopView<Scope> = Scope extends object ? Scope : undefined;
type Fresh<Name, Steps> = Name extends keyof Steps | `[${string}]`
  ? never
  : Name;
type StepOptions<E> = {
  readonly label?: string;
  readonly modelOptions?: E extends { kind: "agent" } ? ModelOptions : never;
};
type LoopResult<Previous, Links> =
  | Previous
  | (Links extends { target: "[BREAK]" | "[CONTINUE]"; result: infer R }
      ? R
      : never);
declare const bodyResult: unique symbol;
type Body = { readonly [bodyResult]: unknown };
type Value<B extends Body> = Data<B[typeof bodyResult]>;
type LoopBody<Input, S extends Schema, Steps, V, Details> = WorkflowBuilder<
  Input,
  S,
  Steps,
  V,
  never,
  unknown,
  false,
  { input: V; index: number } & Details,
  true
>;
type EachOptions<T, M, A> = {
  readonly label?: string;
  readonly map?: (value: ReadonlyData<T>) => M;
} & (
  | {
      readonly initial: A;
      readonly reduce: (
        accumulator: ReadonlyData<A>,
        value: ReadonlyData<NoInfer<M>>,
      ) => NoInfer<A>;
    }
  | { readonly initial?: never; readonly reduce?: never }
);
type Collect<M, A> = { data: [A] extends [never] ? M[] : A };

export class WorkflowBuilder<
  Input,
  S extends Schema,
  Steps = Record<never, never>,
  Previous = unknown,
  Links = never,
  First = unknown,
  FirstAgent extends boolean = false,
  Scope = undefined,
  Start extends boolean = keyof Steps extends never ? true : false,
> {
  declare readonly [bodyResult]: LoopResult<Previous, Links>;
  constructor(
    private readonly schema: S,
    private readonly steps: readonly WorkflowNode[] = [],
    private readonly loop?: WorkflowLoop,
  ) {}

  step<const Name extends string, E extends Exec>(
    name: Fresh<Name, Steps>,
    component: E &
      ValidExec<E> &
      KnownSchemas<E, "inputSchema" | "outputSchema"> &
      (Start extends true
        ? Scope extends object
          ? [Previous] extends [DirectInput<E, undefined, Record<never, never>>]
            ? AgentFields<E, Previous>
            : never
          : unknown
        : [Before<Name, Previous, Links>] extends [{ error: unknown }]
          ? never
          : [Business<Before<Name, Previous, Links>>] extends [
                DirectInput<E, undefined, Record<never, never>>,
              ]
            ? AgentFields<E, Business<Before<Name, Previous, Links>>>
            : never),
    options?: StepOptions<E>,
  ): WorkflowBuilder<
    Input,
    S,
    Steps & Record<Name, StepResult<never, ExecOutput<E>>>,
    StepResult<never, ExecOutput<E>>,
    Links,
    keyof Steps extends never
      ? DirectInput<E, undefined, Record<never, never>>
      : First,
    keyof Steps extends never
      ? E extends { kind: "agent" }
        ? true
        : false
      : FirstAgent,
    Scope,
    false
  >;
  step<
    const Name extends string,
    const Options extends object,
    const Q extends AskRequest,
    const Next extends Routes = Record<never, never>,
    const Result = never,
  >(
    name: Fresh<Name, Steps>,
    options: {
      readonly label?: string;
      readonly ask:
        | (Q & AskRequest<Q>)
        | ((
            this: void,
            step: WorkflowView<Input, Steps, LoopView<Scope>>,
          ) => (Q & AskInput) | Promise<Q & AskInput>);
      readonly output?: {
        readonly transform: ((
          this: void,
          answer: AskResult<Q>,
          step: WorkflowView<Input, Steps, LoopView<Scope>>,
        ) => Result | Promise<Result>) &
          NoInfer<ValidStepResult<Result>> &
          ValidRoutes<NoInfer<Result>, Next, Scope>;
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
    FirstAgent,
    Scope,
    false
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
    name: Fresh<Name, Steps>,
    options: Options &
      OnlyKeys<
        Options,
        Exclude<keyof WorkflowNode, "name" | "ask" | "simple">
      > & {
        readonly label?: string;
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
            step: WorkflowView<Input, Steps, LoopView<Scope>>,
          ) =>
            | ReadonlyData<EffectiveInput<E, In>>
            | Promise<ReadonlyData<EffectiveInput<E, In>>>;
        };
        readonly output?: BoundaryKeys<Options, "output"> & {
          readonly schema?: Out & CheckedSchema<E, Out>;
          readonly transform?: ((
            this: void,
            value: EffectiveOutput<E, Out>,
            step: WorkflowView<Input, Steps, LoopView<Scope>>,
          ) => Result | Promise<Result>) &
            NoInfer<ValidStepResult<Result>> &
            ValidRoutes<NoInfer<Result>, Next, Scope>;
        };
        readonly next?: Next;
      } & ([
        Start extends true
          ? Scope extends object
            ? Previous
            : never
          : Before<Name, Previous, Links>,
      ] extends [DirectInput<E, In, Options>]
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
      : FirstAgent,
    Scope,
    false
  >;
  step(
    name: string,
    component: Exec | Omit<WorkflowNode, "name">,
    options?: StepOptions<Exec>,
  ): unknown {
    const node =
      "kind" in component
        ? { ...options, simple: true, exec: component }
        : component;
    return new WorkflowBuilder(
      this.schema,
      [...this.steps, { ...node, name } as WorkflowNode],
      this.loop,
    );
  }

  forEach<
    const Name extends string,
    B extends Body,
    M = Value<B>,
    A = never,
    Source = StartValue<Name, Previous, Links, Steps, Input>,
  >(
    name: Scope extends undefined
      ? [Source] extends [readonly unknown[]]
        ? Fresh<Name, Steps>
        : never
      : never,
    body: (
      flow: LoopBody<Input, S, Steps, Item<Source>, { total: number }>,
    ) => B,
    options?: EachOptions<Value<B>, M, A> &
      ([M] extends [JsonData<M>] ? unknown : never) &
      ([A] extends [JsonData<A>] ? unknown : never),
  ): WorkflowBuilder<
    Input,
    S,
    Steps & Record<Name, Collect<M, A>>,
    Collect<M, A>,
    Links,
    First,
    FirstAgent,
    "used",
    false
  >;
  forEach(
    name: string,
    body: (flow: never) => Body,
    options?: object,
  ): unknown {
    return this.group(name, body, { ...options, kind: "forEach" });
  }

  repeat<
    const Name extends string,
    B extends {
      readonly [bodyResult]: {
        readonly data: StartValue<Name, Previous, Links, Steps, Input>;
      };
    },
    const Limit extends string = never,
  >(
    name: Scope extends undefined ? Fresh<Name, Steps> : never,
    body: (
      flow: LoopBody<
        Input,
        S,
        Steps,
        StartValue<Name, Previous, Links, Steps, Input>,
        { max: number }
      >,
    ) => B,
    options: {
      readonly label?: string;
      readonly max: number;
      readonly until: (value: ReadonlyData<Value<B>>) => boolean;
      readonly onLimit?: Limit;
    },
  ): WorkflowBuilder<
    Input,
    S,
    Steps & Record<Name, { data: Value<B> }>,
    { data: Value<B> },
    Links | { target: Limit; result: { data: Value<B> } },
    First,
    FirstAgent,
    "used",
    false
  >;
  repeat(name: string, body: (flow: never) => Body, options: object): unknown {
    return this.group(name, body, { ...options, kind: "repeat" });
  }

  private group(name: string, body: (flow: never) => Body, options: object) {
    if (this.loop) throw new Error("A Workflow supports one loop");
    const inner = body(new WorkflowBuilder(this.schema) as never);
    if (
      !(inner instanceof WorkflowBuilder) ||
      inner.loop ||
      !inner.steps.length
    )
      throw new Error(
        "Return a nonempty sequence of Steps without nested loops",
      );
    return new WorkflowBuilder(this.schema, [...this.steps, ...inner.steps], {
      ...options,
      name,
      start: this.steps.length,
      size: inner.steps.length,
    } as WorkflowLoop);
  }

  build(
    this: keyof Steps extends never
      ? never
      : WorkflowBuilder<
          Input,
          S,
          Steps,
          Previous,
          Links,
          First,
          FirstAgent,
          Scope,
          Start
        >,
  ): WorkflowDefinition<Input, First, S, FirstAgent> {
    return {
      kind: "workflow",
      steps: this.steps,
      ...(this.loop && { loop: this.loop }),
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
