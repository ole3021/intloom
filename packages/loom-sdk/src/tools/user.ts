import { z } from "zod";
import type { DefinitionIssue } from "../exec/types.ts";

export const selectionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("option"), value: z.string().min(1) }),
  z.strictObject({ kind: z.literal("custom"), text: z.string().trim().min(1) }),
]);
export type Selection = z.infer<typeof selectionSchema>;
const answerJsonSchema = z.record(z.string(), z.json());

const common = {
  key: z.string().trim().min(1).optional(),
  question: z
    .string()
    .refine((text) => Boolean(text.trim()), "A question is required"),
  context: z.string().optional(),
  allowSkip: z.boolean().optional(),
  allowDefer: z.boolean().optional(),
};
const choices = {
  options: z
    .array(
      z.strictObject({ value: z.string().min(1), label: z.string().min(1) }),
    )
    .min(1)
    .readonly(),
  allowCustom: z.boolean().optional(),
};
function requestSchema<S extends z.ZodType>(schema: S) {
  const fields = { ...common, schema: schema.optional() };
  return z
    .discriminatedUnion("mode", [
      z.strictObject({ ...fields, mode: z.literal("text") }),
      z.strictObject({ ...fields, mode: z.literal("confirm") }),
      z.strictObject({ ...fields, ...choices, mode: z.literal("single") }),
      z.strictObject({ ...fields, ...choices, mode: z.literal("multiple") }),
    ])
    .superRefine((request, context) => {
      if (
        "options" in request &&
        new Set(request.options.map((option) => option.value)).size !==
          request.options.length
      ) {
        context.addIssue({
          code: "custom",
          path: ["options"],
          message: "Option values must be unique",
        });
      }
    });
}

// JSON requests and older question records can both include an answer schema.
export const askInputSchema = requestSchema(answerJsonSchema);
const shapes = {
  text: "string",
  confirm: "boolean",
  single: "object",
  multiple: "array",
} as const;
function conflictingType(
  schema: z.ZodType | z.infer<typeof answerJsonSchema>,
  expected: string,
): string | undefined {
  if (schema instanceof z.ZodType) {
    if (schema instanceof z.ZodPipe)
      return schema.in instanceof z.ZodType
        ? conflictingType(schema.in, expected)
        : undefined;
    if (
      schema instanceof z.ZodOptional ||
      schema instanceof z.ZodNullable ||
      schema instanceof z.ZodDefault ||
      schema instanceof z.ZodPrefault ||
      schema instanceof z.ZodReadonly
    ) {
      const inner = schema.unwrap();
      return inner instanceof z.ZodType
        ? conflictingType(inner, expected)
        : undefined;
    }
    if (schema instanceof z.ZodUnion) {
      const conflicts = schema.options.map((option) =>
        option instanceof z.ZodType
          ? conflictingType(option, expected)
          : undefined,
      );
      return conflicts.every(Boolean) ? conflicts.join(" | ") : undefined;
    }
    if ("coerce" in schema.def && schema.def.coerce) return;
    if (schema instanceof z.ZodLiteral || schema instanceof z.ZodEnum) {
      const types = [
        ...new Set(
          Object.values(
            schema instanceof z.ZodEnum ? schema.enum : [...schema.values],
          ).map((value) => (value === null ? "null" : typeof value)),
        ),
      ];
      return types.some((type) => type === expected)
        ? undefined
        : types.join(" | ");
    }
    if (schema instanceof z.ZodTuple)
      return expected === "array" ? undefined : "array";
  }
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (
    types.every(
      (type) =>
        typeof type === "string" &&
        [
          "number",
          "integer",
          "string",
          "object",
          "array",
          "boolean",
          "null",
        ].includes(type) &&
        type !== expected,
    )
  )
    return types.join(" | ");
}
export const askRequestSchema = requestSchema(
  z.union([z.instanceof(z.ZodType), answerJsonSchema]),
).superRefine(({ mode, schema }, context) => {
  const conflict = schema && conflictingType(schema, shapes[mode]);
  if (conflict)
    context.addIssue({
      code: "custom",
      path: ["schema"],
      message: `Question mode '${mode}' supplies ${shapes[mode]}; the schema expects ${conflict}.`,
    });
});
export type AskInput = z.infer<typeof askInputSchema>;
type Question = z.infer<typeof askRequestSchema>;

type ModeAnswer<Q> = Q extends { mode: "text" }
  ? string
  : Q extends { mode: "confirm" }
    ? boolean
    : Q extends { mode: "single" }
      ? Selection
      : readonly Selection[];
export type AskAnswer<Q> = Q extends { schema: z.ZodType<infer T> }
  ? T
  : ModeAnswer<Q>;
export type AskResult<Q> =
  | { readonly status: "answered"; readonly value: AskAnswer<Q> }
  | (Q extends { allowSkip?: infer S }
      ? true extends S
        ? { readonly status: "skipped" }
        : never
      : never);
type Available<Q> = Q extends { options: readonly { value: infer V }[] }
  ?
      | { kind: "option"; value: V }
      | (Q extends { allowCustom?: infer C }
          ? true extends C
            ? { kind: "custom"; text: string }
            : never
          : never)
  : never;
type RequiredKeys<I> = {
  [K in keyof I]-?: Record<never, never> extends Pick<I, K> ? never : K;
}[keyof I];
type Match<I, A> = A extends unknown
  ? Exclude<RequiredKeys<I>, keyof A> extends never
    ? [I & A] extends [never]
      ? false
      : true
    : false
  : never;
type MaySelect<Q, I> = unknown extends I
  ? true
  : I extends readonly unknown[]
    ? false
    : I extends object
      ? true extends Match<I, Available<Q>>
        ? true
        : false
      : false;
type MaySelectMany<Q, I> = I extends readonly [infer Head, ...infer Rest]
  ? true extends MaySelect<Q, Head>
    ? Rest extends []
      ? true
      : MaySelectMany<Q, Rest>
    : false
  : I extends readonly (infer Item)[]
    ? MaySelect<Q, Item>
    : false;
type Overlap<Q, I> =
  ModeAnswer<Q> extends I
    ? true
    : Q extends { mode: "single" }
      ? MaySelect<Q, I>
      : Q extends { mode: "multiple" }
        ? MaySelectMany<Q, I>
        : I extends ModeAnswer<Q>
          ? true
          : false;
type CheckSchema<Q, S> =
  S extends z.ZodType<infer Output, infer Input>
    ? [Output] extends [ModeAnswer<Q>]
      ? true extends Overlap<Q, Input> & Overlap<Q, Output>
        ? true
        : false
      : false
    : true;
export type AskRequest<Q extends Question = Question> = Q extends unknown
  ? false extends CheckSchema<Q, Q extends { schema: infer S } ? S : never>
    ? DefinitionIssue<`Check the schema input and output. A '${Q["mode"]}' question requires ${(typeof shapes)[Q["mode"]]} answers.`>
    : Q &
        Record<
          Exclude<keyof Q, keyof Extract<Question, { mode: Q["mode"] }>>,
          never
        >
  : never;

export interface UserTools {
  ask<const Q extends AskRequest>(
    request: Q & AskRequest<Q>,
  ): Promise<AskResult<Q>>;
}

export const acceptedAnswerSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("answered"), value: z.json() }),
  z.strictObject({ status: z.literal("skipped") }),
]);
export const askSubmissionSchema = z.discriminatedUnion("status", [
  ...acceptedAnswerSchema.options,
  z.strictObject({ status: z.literal("deferred") }),
]);
export type AskSubmission = z.infer<typeof askSubmissionSchema>;

export function createAnswerSchema(request: AskRequest): z.ZodType {
  const selection = selectionSchema.superRefine((answer, context) => {
    if (!("options" in request)) return;
    if (
      answer.kind === "custom"
        ? !request.allowCustom
        : !request.options.some((option) => option.value === answer.value)
    ) {
      context.addIssue({
        code: "custom",
        message: "Choose a listed option or an allowed custom answer",
      });
    }
  });
  const base: z.ZodType =
    request.mode === "text"
      ? z.string()
      : request.mode === "confirm"
        ? z.boolean()
        : request.mode === "single"
          ? selection
          : z
              .array(selection)
              .min(1)
              .superRefine((answers, context) => {
                const keys = answers.map((answer) => JSON.stringify(answer));
                if (new Set(keys).size !== keys.length)
                  context.addIssue({
                    code: "custom",
                    message: "Selections must not repeat",
                  });
              });
  const schema =
    request.schema instanceof z.ZodType
      ? request.schema
      : request.schema
        ? z.fromJSONSchema(request.schema)
        : undefined;
  return schema ? base.pipe(schema).pipe(base) : base;
}

export function describeQuestion(request: AskRequest) {
  const { schema, ...question } = request;
  if (question.key === undefined) delete question.key;
  if (question.context === undefined) delete question.context;
  if (question.allowSkip === undefined) delete question.allowSkip;
  if (question.allowDefer === undefined) delete question.allowDefer;
  if ("allowCustom" in question && question.allowCustom === undefined)
    delete question.allowCustom;
  return question.key && schema && !(schema instanceof z.ZodType)
    ? { ...question, schema }
    : question;
}
