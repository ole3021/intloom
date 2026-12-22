import type { z } from "zod";
import type { JsonData, ReadonlyData } from "../../json.ts";
import type { AskInput, AskRequest, AskResult } from "../../tools/user.ts";
import type { ModelOptions } from "../agent.ts";
import type { AgentFields, DefinitionIssue, OnlyKeys } from "../types.ts";
import type {
  Accepts,
  Before,
  CheckedComponent,
  CheckedRoute,
  Data,
  EffectiveInput,
  EffectiveOutput,
  Exits,
  Incoming,
  InvalidTargets,
  Link,
  Pending,
  Route,
  Routed,
  Schema,
} from "./connections.ts";
import type {
  Component,
  QuestionDefinition,
  WorkflowDefinition,
  WorkflowNode,
  WorkflowStep,
  WorkflowView,
} from "./definition.ts";

type Letter =
  | "a"
  | "b"
  | "c"
  | "d"
  | "e"
  | "f"
  | "g"
  | "h"
  | "i"
  | "j"
  | "k"
  | "l"
  | "m"
  | "n"
  | "o"
  | "p"
  | "q"
  | "r"
  | "s"
  | "t"
  | "u"
  | "v"
  | "w"
  | "x"
  | "y"
  | "z";
type Alpha = Letter | Uppercase<Letter>;
type ValidName<S, Head extends boolean = true> = string extends S
  ? true
  : S extends `${infer First}${infer Rest}`
    ? First extends
        | Alpha
        | (Head extends true
            ? never
            : "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9")
      ? ValidName<Rest, false>
      : false
    : Head extends true
      ? false
      : true;
type Fresh<Name, Steps> = Name &
  (Name extends keyof Steps
    ? DefinitionIssue<`Duplicate step '${Name & string}' or shadowed outer name`>
    : ValidName<Name> extends true
      ? unknown
      : DefinitionIssue<"Use ASCII letters and digits, starting with a letter.">);
type TargetMessage<Links, Loop> =
  `Target '${InvalidTargets<Links, Loop> & string}' must name a later step in this Workflow scope`;
type Transform<V, View, R> = (
  this: void,
  value: ReadonlyData<V>,
  step: View,
) => R | Promise<R>;
type Mapping<S, Fn> =
  | RequiredMapping<S, Fn>
  | { readonly schema: S; readonly transform?: never };
type RequiredMapping<S, Fn> =
  | Fn
  | { readonly transform: Fn; readonly schema?: S };
type Destination<O> = O extends { route: infer R } ? R : undefined;
type Supplied<O> = O extends
  | { input: (...args: never[]) => infer V }
  | { input: { transform: (...args: never[]) => infer V } }
  ? Awaited<V>
  : never;
type OnlyMapping<O, K extends keyof O> = O[K] extends (
  ...args: never[]
) => unknown
  ? unknown
  : OnlyKeys<O[K], "transform" | "schema">;
type InputMapping<E, In, Source, View> =
  Accepts<E, In, Source> extends true
    ? {
        input?: Mapping<
          In,
          Transform<Source, View, ReadonlyData<EffectiveInput<E, In>>>
        >;
      }
    : {
        input: RequiredMapping<
          In,
          Transform<Source, View, ReadonlyData<EffectiveInput<E, In>>>
        >;
      };
type Value<Result, Default> = [Result] extends [never] ? Default : Result;
type Item<T> = T extends readonly (infer V)[] ? V : never;
type EachOptions<T, M, A> = {
  readonly label?: string;
  readonly map?: (value: ReadonlyData<T>) => M;
} & (
  | {
      readonly initial: A;
      readonly reduce: (
        accumulator: ReadonlyData<A>,
        value: ReadonlyData<Value<NoInfer<M>, T>>,
      ) => NoInfer<A>;
    }
  | { readonly initial?: never; readonly reduce?: never }
);
type Collect<M, A> = [A] extends [never] ? M[] : A;
declare const bodyResult: unique symbol;
type Body<T = unknown> = { readonly [bodyResult]: { result: T; end: unknown } };
type End<B extends Body> = Link<"[END_WORKFLOW]", B[typeof bodyResult]["end"]>;
type EachBody<B extends Body> = B[typeof bodyResult]["result"];

export function ask<const Q extends AskRequest>(
  request: Q & AskRequest<Q>,
): QuestionDefinition<Q, unknown>;
export function ask<const Q extends AskInput, View>(
  request: (this: void, step: View) => Q | Promise<Q>,
): QuestionDefinition<Q, View>;
export function ask(
  request: QuestionDefinition["request"],
): QuestionDefinition {
  return { kind: "ask", request };
}

type Contract = Pick<WorkflowDefinition, "inputSchema" | "outputSchema">;
type Input<C extends Contract> = z.output<C["inputSchema"]>;
type View<C extends Contract, Steps, Loop> = WorkflowView<
  Input<C>,
  Steps,
  Loop
>;
type Invocation = Exclude<Component, QuestionDefinition>;
type After<
  C extends Contract,
  Steps,
  Name extends string,
  Links,
  Loop,
  Options,
  T,
> = WorkflowBuilder<
  C,
  Steps & Record<Name, T>,
  Destination<Options> extends undefined ? T : never,
  Pending<Links, Name> | Routed<T, Destination<Options>>,
  Loop,
  false
>;

export class WorkflowBuilder<
  C extends Contract,
  Steps = Record<never, never>,
  Previous = Input<C>,
  Links = never,
  Loop = undefined,
  Empty extends boolean = true,
> {
  declare readonly [bodyResult]: Empty extends true
    ? undefined
    : [InvalidTargets<Links, Loop>] extends [never]
      ? {
          result:
            | Previous
            | Incoming<Links, "[BREAK]">
            | (Loop extends { max: number }
                ? Incoming<Links, "[CONTINUE]">
                : never);
          end: Incoming<Links, "[END_WORKFLOW]">;
        }
      : DefinitionIssue<TargetMessage<Links, Loop>>;

  constructor(
    private readonly contract: C,
    private readonly steps: readonly WorkflowNode[] = [],
  ) {}

  step<
    const Name extends string,
    Q extends AskRequest,
    const Options extends object,
    const Result = never,
  >(
    name: Fresh<Name, Steps>,
    component: QuestionDefinition<Q, View<C, Steps, Loop>>,
    options?: Options &
      OnlyKeys<Options, "output" | "route" | "label"> &
      OnlyMapping<Options, keyof Options & "output"> & {
        readonly label?: string;
        readonly output?: RequiredMapping<
          never,
          Transform<AskResult<Q>, View<C, Steps, Loop>, Result>
        > &
          Data<NoInfer<Result>>;
        readonly route?: Route<
          Value<Result, AskResult<Q>>,
          View<C, Steps, Loop>
        > &
          CheckedRoute<Value<Result, AskResult<Q>>, Destination<Options>, Loop>;
      },
  ): After<C, Steps, Name, Links, Loop, Options, Value<Result, AskResult<Q>>>;
  step<const Name extends string, E extends Invocation>(
    name: Fresh<Name, Steps>,
    component: E &
      CheckedComponent<E, undefined, undefined> &
      (Accepts<E, undefined, Before<Name, Previous, Links>> extends true
        ? unknown
        : never),
  ): WorkflowBuilder<
    C,
    Steps & Record<Name, EffectiveOutput<E, undefined>>,
    EffectiveOutput<E, undefined>,
    Pending<Links, Name>,
    Loop,
    false
  >;
  step<
    const Name extends string,
    E extends Invocation,
    const Options extends object,
    In extends Schema = undefined,
    Out extends Schema = undefined,
    const Result = never,
  >(
    name: Fresh<Name, Steps>,
    component: E & CheckedComponent<E, In, Out>,
    options: Options &
      OnlyKeys<
        Options,
        "input" | "output" | "route" | "modelOptions" | "label"
      > &
      OnlyMapping<Options, keyof Options & "input"> &
      OnlyMapping<Options, keyof Options & "output"> &
      InputMapping<
        E,
        In,
        Before<Name, Previous, Links>,
        View<C, Steps, Loop>
      > & {
        readonly label?: string;
        readonly modelOptions?: [E] extends [{ kind: "agent" }]
          ? ModelOptions
          : never;
        readonly output?: Mapping<
          Out,
          Transform<EffectiveOutput<E, Out>, View<C, Steps, Loop>, Result>
        > &
          Data<NoInfer<Result>>;
        readonly route?: Route<
          Value<Result, EffectiveOutput<E, Out>>,
          View<C, Steps, Loop>
        > &
          CheckedRoute<
            Value<Result, EffectiveOutput<E, Out>>,
            Destination<Options>,
            Loop
          >;
      } & AgentFields<E, Supplied<Options>>,
  ): After<
    C,
    Steps,
    Name,
    Links,
    Loop,
    Options,
    Value<Result, EffectiveOutput<E, Out>>
  >;
  step(name: string, component: Component, options?: object): unknown {
    const { input, output } = (options ?? {}) as WorkflowStep;
    return new WorkflowBuilder(this.contract, [
      ...this.steps,
      {
        ...options,
        name,
        exec: component,
        ...(typeof input === "function" && { input: { transform: input } }),
        ...(typeof output === "function" && { output: { transform: output } }),
      },
    ]);
  }

  map<const Name extends string, const Result = never>(
    name: Fresh<Name, Steps>,
    transform: ((
      this: void,
      value: ReadonlyData<Before<Name, Previous, Links>>,
      step: View<C, Steps, Loop>,
    ) => Result) &
      Data<NoInfer<Result>>,
  ): WorkflowBuilder<
    C,
    Steps & Record<Name, Result>,
    Result,
    Pending<Links, Name>,
    Loop,
    false
  > {
    return new WorkflowBuilder(this.contract, [
      ...this.steps,
      { kind: "map", name, transform },
    ]);
  }

  forEach<
    const Name extends string,
    B extends Body,
    M = never,
    A = never,
    Source = Before<Name, Previous, Links>,
  >(
    name: [Source] extends [readonly unknown[]] ? Fresh<Name, Steps> : never,
    body: (
      flow: WorkflowBuilder<
        C,
        Steps,
        Item<Source>,
        never,
        { input: Item<Source>; index: number; total: number }
      >,
    ) => B,
    options?: EachOptions<EachBody<B>, M, A> &
      ([M] extends [JsonData<M>] ? unknown : never) &
      ([A] extends [JsonData<A>] ? unknown : never),
  ): WorkflowBuilder<
    C,
    Steps & Record<Name, Collect<Value<M, EachBody<B>>, A>>,
    Collect<Value<M, EachBody<B>>, A>,
    Pending<Links, Name> | End<B>,
    Loop,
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
    B extends Body<ReadonlyData<Before<Name, Previous, Links>>>,
    const Limit extends string = never,
  >(
    name: Fresh<Name, Steps>,
    body: (
      flow: WorkflowBuilder<
        C,
        Steps,
        Before<Name, Previous, Links>,
        never,
        { input: Before<Name, Previous, Links>; index: number; max: number }
      >,
    ) => B,
    options: {
      readonly label?: string;
      readonly max: number;
      readonly until: (value: ReadonlyData<EachBody<B>>) => boolean;
      readonly onLimit?: ValidName<Limit> extends true ? Limit : never;
    },
  ): WorkflowBuilder<
    C,
    Steps & Record<Name, EachBody<B>>,
    EachBody<B>,
    Pending<Links, Name> | End<B> | Link<Limit, EachBody<B>>,
    Loop,
    false
  >;
  repeat(name: string, body: (flow: never) => Body, options: object): unknown {
    return this.group(name, body, { ...options, kind: "repeat" });
  }

  private group(name: string, body: (flow: never) => Body, options: object) {
    const inner: unknown = body(new WorkflowBuilder(this.contract) as never);
    if (!(inner instanceof WorkflowBuilder) || !inner.steps.length)
      throw new Error("Return a nonempty sequence of Workflow nodes");
    return new WorkflowBuilder(this.contract, [
      ...this.steps,
      { ...options, name, steps: inner.steps } as WorkflowNode,
    ]);
  }

  build(
    this: this &
      (Empty extends true
        ? never
        : Loop extends undefined
          ? [InvalidTargets<Links, Loop>] extends [never]
            ? [ReadonlyData<Exits<Previous, Links>>] extends [
                ReadonlyData<z.input<C["outputSchema"]>>,
              ]
              ? unknown
              : DefinitionIssue<"Every Workflow exit must match outputSchema.">
            : DefinitionIssue<TargetMessage<Links, Loop>>
          : never),
  ): WorkflowDefinition<C["inputSchema"], C["outputSchema"]> {
    return { ...this.contract, kind: "workflow", steps: this.steps };
  }
}

export function workflow<const C extends Contract>(
  options: C &
    OnlyKeys<C, keyof Contract> &
    NoInfer<Data<Input<C>> & Data<z.output<C["outputSchema"]>>>,
): WorkflowBuilder<C> {
  return new WorkflowBuilder<C>(options);
}
