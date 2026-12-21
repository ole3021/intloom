import type { z } from "zod";
import type { AgentDefinition, AgentInput } from "../exec/agent.ts";
import type {
  EntryAgent,
  EntryCode,
  Exec,
  ExecInput,
  ExecOutput,
  DefinitionIssue,
  KnownSchemas,
  AgentFields,
  OnlyKeys,
  ValidExec,
} from "../exec/types.ts";
import type { EffectiveOutput } from "../exec/workflow/connections.ts";
import type { InputDescription } from "./display.ts";
import type {
  WorkflowDefinition,
  WorkflowInputBoundary,
} from "../exec/workflow/definition.ts";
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

// A Workflow declared against another SDK has its own optional symbol keys.
// Only a known direct Agent should restrict the public fields.
type AgentTarget<E> =
  E extends WorkflowInputBoundary<never, never, Schema, infer Direct>
    ? [Direct] extends [true]
      ? AgentDefinition
      : E
    : E;

type AcceptsPublic<E, Public> =
  E extends WorkflowInputBoundary<infer I, never, infer S>
    ? [Public] extends [I]
      ? [S] extends [undefined]
        ? E
        : [S] extends [z.ZodType<Public>]
          ? E
          : never
      : never
    : E;

type CheckedTarget<E, Public, Supplied, Standard extends boolean> = [
  Supplied,
] extends [JsonData<Supplied>]
  ? E extends EntryCode
    ? [Supplied] extends [ExecInput<E>]
      ? ExecOutput<E> extends JsonResult<ExecOutput<E>>
        ? KnownSchemas<E, "outputSchema"> & CodeDefaultInput<E> & CodeResult<E>
        : never
      : never
    : E extends EntryAgent
      ? Standard extends true
        ? E
        : [Supplied] extends [AgentInput]
          ? E & AgentFields<E, Supplied>
          : never
      : E extends WorkflowInputBoundary<never, infer First>
        ? [E, Supplied] extends [AcceptsPublic<E, Public>, First]
          ? E & AgentFields<AgentTarget<E>, Supplied>
          : never
        : never
  : never;

type Schema = z.ZodType | undefined;
type PublicSchema<E, S> = S extends z.ZodType
  ? S
  : E extends WorkflowInputBoundary<never, never, infer W extends z.ZodType>
    ? W
    : undefined;
type Parsed<S> = S extends z.ZodType ? z.output<S> : LoomInput;
type PublicInput<E, S> = Parsed<PublicSchema<E, S>>;

type CheckedComponent<E, Input, Adapter, Standard extends boolean> = [
  Input,
] extends [JsonData<Input>]
  ? [Adapter] extends [undefined]
    ? CheckedTarget<E, Input, Input, Standard>
    : [Adapter] extends [(this: void, input: Input) => infer Result]
      ? CheckedTarget<E, Input, Awaited<Result>, false>
      : never
  : never;

type CheckedWrapper<E, S, A> = S extends z.ZodType
  ? E extends WorkflowInputBoundary<never, never, z.ZodType>
    ? never
    : CheckedComponent<E, z.output<S>, A, false>
  : CheckedComponent<E, PublicInput<E, S>, A, true>;

type Adapter<Options> = Options extends { fromEntryInput: infer A }
  ? A
  : undefined;
type InputSchema<Options> = Options extends {
  inputSchema: infer S extends z.ZodType;
}
  ? S
  : undefined;

type Receiver<E> =
  E extends WorkflowDefinition<never, infer First>
    ? (value: First) => void
    : (value: ExecInput<E>) => void;
type TargetInput<E> =
  Receiver<E> extends (value: infer Input) => void ? Input : never;

type Adapted<Options> =
  Adapter<Options> extends (...args: never[]) => infer Result
    ? Awaited<Result>
    : never;
type OutputMapper<E, S, Result> = [E] extends [Exec]
  ? (
      this: void,
      value: EffectiveOutput<E, undefined>,
      input: PublicInput<E, S>,
    ) => Result | Promise<Result>
  : never;

export function entry<
  const Options extends object,
  E extends Exec | WorkflowDefinition,
  S extends Schema = undefined,
  const Result = never,
>(
  options: Options &
    OnlyKeys<
      Options,
      | "exec"
      | "inputSchema"
      | "inputDescription"
      | "fromEntryInput"
      | "toEntryOutput"
    > & {
      readonly exec: E &
        ([E] extends [AcceptsPublic<E, PublicInput<E, S>>]
          ? unknown
          : DefinitionIssue<"Keep the inferred Workflow type and match its public input schema.">) &
        KnownSchemas<E, "outputSchema"> &
        ([E] extends [Exec] ? ValidExec<E> : unknown) &
        AgentFields<AgentTarget<E>, Adapted<Options>> &
        (S extends z.ZodType
          ? E extends WorkflowDefinition<never, never, z.ZodType>
            ? never
            : unknown
          : unknown);
      readonly inputSchema?: S;
      readonly inputDescription?: NoInfer<InputDescription<PublicSchema<E, S>>>;
      readonly toEntryOutput?: OutputMapper<E, S, Result> &
        ([NoInfer<Result>] extends [JsonResult<Result>] ? unknown : never);
      readonly fromEntryInput?: (
        this: void,
        input: PublicInput<E, S>,
      ) => TargetInput<E> | Promise<TargetInput<E>>;
    } & ([E] extends [CheckedWrapper<E, S, undefined>]
      ? unknown
      : { fromEntryInput: unknown }),
): Options & { readonly kind: "entry" } {
  return { ...options, kind: "entry" };
}

export type CheckedEntry<E, Input = never, A = undefined> = E extends {
  kind: "entry";
  exec: infer Target;
}
  ? [Target] extends [CheckedWrapper<Target, InputSchema<E>, Adapter<E>>]
    ? E extends { toEntryOutput: unknown }
      ? [Target] extends [EntryCode | EntryAgent]
        ? E
        : never
      : E
    : Extract<
        CheckedWrapper<Target, InputSchema<E>, Adapter<E>>,
        DefinitionIssue<string>
      >
  : [Input] extends [never]
    ? CheckedComponent<E, PublicInput<E, undefined>, A, true>
    : CheckedComponent<E, Input, A, false>;
