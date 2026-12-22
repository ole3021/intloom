import type { JsonData, JsonResult } from "../json.ts";
import type { AgentDefinition, AgentInput } from "./agent.ts";
import type { CodeDefinition } from "./code.ts";

export type Exec<Input = never> =
  | CodeDefinition<Input, unknown>
  | ([Input] extends [AgentInput] ? AgentDefinition : never);

export type EntryCode = CodeDefinition<never, unknown>;
export type EntryAgent = AgentDefinition;

export type ExecInput<E> = E extends AgentDefinition
  ? AgentInput
  : E extends { fn: (input: infer I, ...args: never[]) => unknown }
    ? I
    : never;

export type ExecOutput<E> =
  E extends AgentDefinition<infer R>
    ? R
    : E extends { fn: (...args: never[]) => infer R }
      ? Awaited<R>
      : never;

declare const issue: unique symbol;
export type DefinitionIssue<Reason extends string> = {
  readonly [issue]: Reason;
};
export type OnlyKeys<T, Keys extends string> = Record<
  Exclude<keyof T, Keys>,
  never
>;

// An optional schema on a widened annotation hides whether a boundary transforms data.
type HiddenSchema<E, K extends string> = E extends { kind: "code" }
  ? K extends keyof E
    ? undefined extends E[K]
      ? Exclude<E[K], undefined>
      : never
    : never
  : never;
export type KnownSchemas<E, K extends string> = [HiddenSchema<E, K>] extends [
  never,
]
  ? unknown
  : DefinitionIssue<"Keep code() inference or use satisfies CodeDefinition to preserve schema types.">;

type ExtraAgentKeys<T> = T extends object
  ? Exclude<keyof T, keyof Exclude<AgentInput, string>>
  : never;
export type AgentFields<E, T> = [Extract<E, AgentDefinition>] extends [never]
  ? unknown
  : [ExtraAgentKeys<T>] extends [never]
    ? unknown
    : DefinitionIssue<`Unexpected Agent field '${ExtraAgentKeys<T> & string}'. Select prompt and optional instructions in fromEntryInput or input.transform.`>;

export type ValidExec<E> =
  E extends AgentDefinition<infer R>
    ? unknown extends R
      ? DefinitionIssue<"Preserve agent() inference or specify AgentDefinition<Result>.">
      : [R] extends [JsonData<R>]
        ? E
        : never
    : [ExecOutput<E>] extends [JsonResult<ExecOutput<E>>]
      ? E extends { fn: () => unknown }
        ? E
        : [ExecInput<E>] extends [JsonData<ExecInput<E>>]
          ? E
          : never
      : never;
