import type { z } from "zod";
import type { AgentDefinition } from "../exec/agent.ts";
import type { CodeDefinition } from "../exec/code.ts";
import type { ExecInput, ExecOutput } from "../exec/types.ts";
import type { WorkflowDefinition } from "../exec/workflow.ts";
import type { JsonData, JsonResult } from "../json.ts";
import type { LoomInput } from "./input.ts";

type CodeDefaultInput<E> = E extends { inputSchema: infer S extends z.ZodType }
  ? z.output<S> extends ExecInput<E>
    ? E
    : never
  : E;

type CodeResult<E> = E extends { outputSchema: infer S extends z.ZodType }
  ? ExecOutput<E> extends z.input<S>
    ? z.output<S> extends JsonResult<z.output<S>>
      ? E
      : never
    : never
  : E;

export type CheckedEntry<
  E,
  Input = LoomInput,
  Adapted extends boolean = false,
> = [Input] extends [JsonData<Input>]
  ? E extends CodeDefinition<never, unknown>
    ? [Input] extends [Adapted extends true ? unknown : ExecInput<E>]
      ? ExecOutput<E> extends JsonResult<ExecOutput<E>>
        ? CodeDefaultInput<E> & CodeResult<E>
        : never
      : never
    : E extends AgentDefinition
      ? E
      : E extends WorkflowDefinition<infer I>
        ? [Input] extends [I]
          ? E
          : never
        : never
  : never;
