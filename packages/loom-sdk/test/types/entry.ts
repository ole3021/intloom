import { z } from "zod";
import { agent, code, entry, workflow } from "../../src/index.ts";
import type { CheckedEntry } from "../../src/framework.ts";

const increment = code({ fn: (value: number) => value + 1 });
const emptyStep = { kind: "workflow", steps: [{ name: "missing" }] } as const;
// @ts-expect-error Each step still requires an execution or a question.
const malformed: CheckedEntry<typeof emptyStep> = emptyStep;
const wrongContext = {
  kind: "code",
  fn: (_: unknown, ctx: Date) => ctx.getTime(),
} as const;
// @ts-expect-error Entry validation requires a compatible execution context.
const invalidCode: CheckedEntry<typeof wrongContext> = wrongContext;
void [malformed, invalidCode];
const reporter = agent({ instructions: "Report." });
const inputSchema = z.string().transform((value) => ({ text: value }));
entry({ exec: reporter });
const adapted = entry({
  exec: increment,
  inputSchema,
  fromEntryInput: async ({ text }) => text.length,
});
entry({
  exec: reporter,
  inputSchema,
  fromEntryInput: ({ text }) => ({ prompt: text }),
});
// @ts-expect-error An entry cannot hand a string to a numeric Code.
entry({
  exec: increment,
  inputSchema: z.string(),
});
entry({
  exec: increment,
  inputSchema,
  // @ts-expect-error An adapter must return the target's required input.
  fromEntryInput: ({ text }) => text,
});
entry({
  exec: increment,
  inputSchema,
  // @ts-expect-error The adapter receives the public schema's parsed value.
  fromEntryInput: (text: string) => text.length,
});
// @ts-expect-error An Agent accepts a prompt, not an arbitrary object.
entry({
  exec: reporter,
  inputSchema,
});

const numbered = workflow(inputSchema)
  .step("first", { exec: increment })
  .build();
entry({ exec: numbered, fromEntryInput: async ({ text }) => text.length });
entry({
  // @ts-expect-error An entry and its Workflow cannot both own a schema.
  exec: numbered,
  inputSchema: z.number(),
});
// @ts-expect-error The Workflow's first component requires an adapter.
const invalid: CheckedEntry<typeof numbered> = numbered;
const ok: CheckedEntry<
  typeof numbered,
  { text: string },
  (value: { text: string }) => Promise<number>
> = numbered;
void [invalid, ok];

const first = workflow(z.number()).step("increment", { exec: increment });
const next = code({ fn: (value: { data: number }) => value.data + 1 });
first.step("again", { exec: next });
first.step("map", {
  exec: increment,
  input: { transform: ({ data }) => data },
});
first.step("check", {
  exec: increment,
  input: { schema: z.object({ data: z.number() }).transform((x) => x.data) },
});
// @ts-expect-error The Step receives the complete result, including data.
first.step("bad", { exec: increment });
first.step("bad-map", {
  exec: increment,
  // @ts-expect-error Input mapping must produce a number.
  input: { transform: ({ data }) => String(data) },
});
first.step("bad-output", {
  exec: next,
  // @ts-expect-error The output schema must accept the raw result.
  output: { schema: z.string() },
});

const branch = workflow(z.number())
  .step("choose", {
    exec: increment,
    output: {
      transform: (value) =>
        value > 0 ? { data: "positive", next: "skip" } : { data: value },
    },
    next: { skip: "end" },
  })
  .step("other", { exec: next });
// @ts-expect-error The skipped branch sends a string to the final Step.
branch.step("end", { exec: next });
branch.step("end", {
  exec: next,
  input: {
    transform: (value) => ({
      data: typeof value.data === "string" ? value.data.length : value.data,
    }),
  },
});
branch.step("end", {
  exec: next,
  // @ts-expect-error The transform must accept both possible result types.
  input: { transform: (value: { data: number }) => value },
});

const adaptedCheck: CheckedEntry<typeof adapted> = adapted;
const transformed = workflow(z.string())
  .step("first", {
    exec: increment,
    input: { transform: (_, view) => view.input.length },
  })
  .build();
const firstCheck: CheckedEntry<typeof transformed> = transformed;
void [adaptedCheck, firstCheck];

workflow(z.number()).step("wrong-route", {
  exec: increment,
  output: {
    // @ts-expect-error A known route name must appear in the routing table.
    transform: (value) => ({ data: value, next: "missing" }),
  },
  next: { skip: "end" },
});
first.step("invalid-code-schema", {
  // @ts-expect-error The default output schema cannot return a non-JSON Date.
  exec: code({
    fn: () => "today",
    outputSchema: z.string().transform(() => new Date()),
  }),
});
// @ts-expect-error The selected target may be incompatible with the direct predecessor.
first.step("union", { exec: Math.random() ? next : increment });
