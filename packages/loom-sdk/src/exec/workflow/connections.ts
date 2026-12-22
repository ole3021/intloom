import type { z } from "zod";
import type { JsonData, ReadonlyData } from "../../json.ts";
import type { AskResult } from "../../tools/user.ts";
import type {
  AgentFields,
  DefinitionIssue,
  ExecInput,
  ExecOutput,
  KnownSchemas,
  ValidExec,
} from "../types.ts";
import type {
  Component,
  QuestionDefinition,
  WorkflowDefinition,
  WorkflowInput,
} from "./definition.ts";

export type Schema = z.ZodType | undefined;
export type Data<T> = [T] extends [JsonData<T>]
  ? unknown
  : DefinitionIssue<"Return a JSON value. Use null instead of void or undefined.">;

type Receiver<E, S> = E extends QuestionDefinition
  ? (value: unknown) => void
  : S extends z.ZodType
    ? (value: z.input<S>) => void
    : E extends { inputSchema: infer Default extends z.ZodType }
      ? (value: z.input<Default>) => void
      : (value: ExecInput<E>) => void;
// A mapping must work for every receiver, including a union of components.
export type EffectiveInput<E, S> =
  Receiver<E, S> extends (value: infer I) => void ? I : never;
export type EffectiveOutput<E, S> = S extends z.ZodType
  ? z.output<S>
  : E extends { outputSchema: infer Default extends z.ZodType }
    ? z.output<Default>
    : E extends QuestionDefinition<infer Q>
      ? AskResult<Q>
      : ExecOutput<E>;

type Target<E> = E extends WorkflowDefinition ? WorkflowInput<E> : ExecInput<E>;
type InvalidInput<E, I> = E extends Component
  ? [I] extends [Target<E>]
    ? never
    : E
  : never;
type Parsed<E, S, Fallback> = S extends z.ZodType
  ? z.output<S>
  : E extends { inputSchema: infer Default extends z.ZodType }
    ? z.output<Default>
    : Fallback;
export type Accepts<E, In, Value> = [E] extends [QuestionDefinition]
  ? true
  : [ReadonlyData<Value>] extends [ReadonlyData<EffectiveInput<E, In>>]
    ? unknown extends AgentFields<E, Parsed<E, In, Value>>
      ? true
      : false
    : false;
type CheckedInput<E, In> = [E] extends [QuestionDefinition]
  ? unknown
  : [InvalidInput<E, Parsed<E, In, never>>] extends [never]
    ? Data<Parsed<E, In, never>> & AgentFields<E, Parsed<E, In, never>>
    : never;
type OutputBeforeSchema<E> = E extends WorkflowDefinition
  ? z.output<E["outputSchema"]>
  : ExecOutput<E>;
type CheckedOutput<E, Out> = Out extends z.ZodType
  ? [ReadonlyData<OutputBeforeSchema<E>>] extends [ReadonlyData<z.input<Out>>]
    ? unknown
    : never
  : unknown;

type Connected<E, In, Out> = ([E] extends [
  WorkflowDefinition | QuestionDefinition,
]
  ? unknown
  : ValidExec<E> &
      KnownSchemas<
        E,
        | (In extends undefined ? "inputSchema" : never)
        | (Out extends undefined ? "outputSchema" : never)
      > &
      Data<ExecOutput<E>>) &
  CheckedInput<E, In> &
  CheckedOutput<E, Out> &
  Data<EffectiveOutput<E, Out>>;
export type CheckedComponent<E, In, Out> = [Connected<E, In, Out>] extends [
  never,
]
  ? DefinitionIssue<"Check the incoming value and component schemas. Supply an input transform if needed.">
  : Connected<E, In, Out>;

type CaseTable = Readonly<Record<string, string>>;
type CaseKeys<C> = `${keyof C & (string | number)}`;
type Key = string | number | boolean;
type Keys<Value, Field extends PropertyKey> =
  Value extends Record<Field, infer V extends Key> ? `${V}` : never;
export type Route<Value, View> =
  | string
  | { readonly by: string; readonly cases: CaseTable; readonly select?: never }
  | {
      readonly select: (
        this: void,
        value: ReadonlyData<Value>,
        step: View,
      ) => string;
      readonly cases: CaseTable;
      readonly by?: never;
    };
type CheckedCases<V, R> = R extends {
  by: infer F extends string;
  cases: infer C;
}
  ? [V] extends [Record<F, Key>]
    ? [Keys<V, F>] extends [CaseKeys<C>]
      ? [CaseKeys<C>] extends [Keys<V, F>]
        ? unknown
        : never
      : never
    : never
  : R extends { select: (...args: never[]) => infer K; cases: infer C }
    ? [K] extends [CaseKeys<C>]
      ? unknown
      : never
    : unknown;
type Destinations<R> = R extends string
  ? R
  : R extends { cases: infer C }
    ? C[keyof C]
    : never;
type ValidRoute<Value, R, Loop> = [Loop] extends [undefined]
  ? Extract<Destinations<R>, "[BREAK]" | "[CONTINUE]"> extends never
    ? CheckedCases<Value, R>
    : never
  : CheckedCases<Value, R>;
export type CheckedRoute<Value, R, Loop> = [
  ValidRoute<Value, R, Loop>,
] extends [never]
  ? DefinitionIssue<"Match every route case and use controls in their own scope.">
  : unknown;
type Narrow<V, F extends string, K> = V extends unknown
  ? K extends Keys<V, F>
    ? V
    : never
  : never;
export type Link<T, V> = { target: T; value: V };
export type Routed<V, R> = R extends string
  ? Link<R, V>
  : R extends { cases: infer C }
    ? {
        [K in keyof C]: Link<
          C[K],
          R extends { by: infer F extends string }
            ? Narrow<V, F, `${K & (string | number)}`>
            : V
        >;
      }[keyof C]
    : never;
export type Incoming<Links, Target> =
  Links extends Link<infer T, infer V> ? (Target extends T ? V : never) : never;
// Resolve a link only when a later sibling is added in this sequence.
export type Pending<Links, Name> = string extends Name
  ? Links
  : Exclude<Links, Link<Name, unknown>>;
export type Before<Name, Previous, Links> = Previous | Incoming<Links, Name>;
export type Exits<Previous, Links> = Before<"[END_WORKFLOW]", Previous, Links>;
export type InvalidTargets<Links, Loop> =
  Links extends Link<infer T, unknown>
    ? T extends
        | "[END_WORKFLOW]"
        | (Loop extends undefined ? never : "[BREAK]" | "[CONTINUE]")
      ? never
      : T
    : never;
