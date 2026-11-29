import type { JsonData, JsonResult } from "../json.ts";
import type { AgentDefinition, AgentInput } from "./agent.ts";
import type { CodeDefinition } from "./code.ts";

export type Exec = CodeDefinition<never, unknown> | AgentDefinition;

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
  ExecInput<E> extends JsonData<ExecInput<E>>
    ? ExecOutput<E> extends JsonResult<ExecOutput<E>>
      ? unknown
      : never
    : never;

export function getExecKind(value: unknown): "code" | "agent" | undefined {
  if (typeof value !== "object" || value === null) return;
  if ("kind" in value && value.kind === "agent") return "agent";
  if ("fn" in value) return "code";
}
