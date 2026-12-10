import type { JsonData, JsonResult } from "../json.ts";
import type { AgentDefinition, AgentInput } from "./agent.ts";
import type { CodeDefinition } from "./code.ts";

export type Exec<Input = never> =
  | CodeDefinition<Input, unknown>
  | ([Input] extends [AgentInput] ? AgentDefinition : never);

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

export type ValidExec<E> =
  ExecOutput<E> extends JsonResult<ExecOutput<E>>
    ? E extends { fn: () => unknown }
      ? unknown
      : ExecInput<E> extends JsonData<ExecInput<E>>
        ? unknown
        : never
    : never;
