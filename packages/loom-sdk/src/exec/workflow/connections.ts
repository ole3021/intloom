import type { z } from "zod";
import type { JsonData, JsonResult } from "../../json.ts";
import type { ExecInput, ExecOutput, DefinitionIssue } from "../types.ts";
import type { StepResultShape } from "./definition.ts";

export type Schema = z.ZodType | undefined;
export type Routes = Readonly<Record<string, string>>;

type SchemaReceiver<S> = S extends z.ZodType
  ? (value: z.input<S>) => void
  : never;
type MappedReceiver<E, S> = S extends z.ZodType
  ? SchemaReceiver<S>
  : E extends { inputSchema: infer Default extends z.ZodType }
    ? SchemaReceiver<Default>
    : (value: ExecInput<E>) => void;
// A transform must satisfy every possible receiver, including a union of components.
export type EffectiveInput<E, S> =
  MappedReceiver<E, S> extends (value: infer I) => void ? I : never;
export type EffectiveOutput<E, S> = S extends z.ZodType
  ? z.output<S>
  : E extends { outputSchema: infer Default extends z.ZodType }
    ? z.output<Default>
    : ExecOutput<E>;

type AllowedResult<E, T> = [E] extends [{ kind: "code" }]
  ? JsonResult<T>
  : JsonData<T>;
type InvalidOutputSchema<E, S> = S extends z.ZodType
  ? [ExecOutput<E>] extends [z.input<S>]
    ? [z.output<S>] extends [AllowedResult<E, z.output<S>>]
      ? never
      : S
    : S
  : never;
export type CheckedSchema<E, S> = [InvalidOutputSchema<E, S>] extends [never]
  ? unknown
  : never;

type Payload<T> = Required<T>[keyof T & ("data" | "error")];
type InvalidResult<T> = T extends undefined
  ? never
  : T extends (...args: never[]) => unknown
    ? T
    : T extends object & StepResultShape<unknown>
      ? Exclude<keyof T, keyof StepResultShape<unknown>> extends never
        ? [Payload<T>] extends [JsonData<Payload<T>>]
          ? never
          : T
        : T
      : T;
export type ValidStepResult<T> = [InvalidResult<T>] extends [never]
  ? unknown
  : DefinitionIssue<"Return a Step result such as { data: value }. Use only data or error and an optional next.">;

type DefaultResult<T> = T extends void
  ? Record<never, never>
  : { readonly data: T };

export type StepResult<T, Fallback> = [T] extends [never]
  ? DefaultResult<Fallback>
  : T extends void
    ? Record<never, never>
    : T;

type RouteKey<Result> = Result extends { next?: infer Key }
  ? Extract<Key, string>
  : never;

// Dynamic string routes still need Kernel validation after the transform runs.
export type ValidRoutes<Result, Next extends Routes, Loop = undefined> =
  string extends RouteKey<Result>
    ? unknown
    : [RouteKey<Result>] extends [
          | keyof Next
          | "[END_WORKFLOW]"
          | (Loop extends object ? "[BREAK]" | "[CONTINUE]" : never),
        ]
      ? unknown
      : never;

export type CheckedOutput<E, Out> =
  EffectiveOutput<E, Out> extends JsonResult<EffectiveOutput<E, Out>>
    ? unknown
    : never;

export type Sequential<T> = T extends { next: string } ? never : T;
export type Routed<T, Next extends Routes> = T extends { next?: infer Key }
  ? { target: Key extends keyof Next ? Next[Key] : Key; result: T }
  : never;
export type Before<Name, Previous, Links> =
  | Previous
  | (Links extends { target: infer Target; result: infer Result }
      ? Name extends Target
        ? Result
        : never
      : never);

// A schema accepts dynamic input and guards the call. Otherwise the component
// must accept every incoming result, including values from skipped positions.
type Receiver<E> = E extends { inputSchema: z.ZodType }
  ? (value: unknown) => void
  : (value: ExecInput<E>) => void;
export type DirectInput<E, In, Options> = Options extends {
  input: { transform: unknown };
}
  ? unknown
  : In extends z.ZodType
    ? unknown
    : Receiver<E> extends (value: infer Input) => void
      ? Input
      : never;
