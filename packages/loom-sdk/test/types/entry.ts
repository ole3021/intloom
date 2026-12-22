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
entry({ component: reporter });
const adapted = entry({
  component: increment,
  inputSchema,
  mapInput: async ({ text }) => text.length,
});
entry({
  component: reporter,
  inputSchema,
  mapInput: ({ text }) => ({ prompt: text }),
});
// @ts-expect-error An entry cannot hand a string to a numeric Code.
entry({
  component: increment,
  inputSchema: z.string(),
});
entry({
  component: increment,
  inputSchema,
  // @ts-expect-error An adapter must return the target's required input.
  mapInput: ({ text }) => text,
});
entry({
  component: increment,
  inputSchema,
  // @ts-expect-error The adapter receives the public schema's parsed value.
  mapInput: (text: string) => text.length,
});
// @ts-expect-error An Agent accepts a prompt, not an arbitrary object.
entry({
  component: reporter,
  inputSchema,
});

const numbers = { inputSchema: z.number(), outputSchema: z.number() };
const numbered = workflow(numbers).step("first", increment).build();
entry({ component: numbered });
// @ts-expect-error A Workflow cannot be adapted by an entry.
entry({ component: numbered, mapInput: async () => 3 });
// @ts-expect-error An entry and its Workflow cannot both own a schema.
entry({ component: numbered, inputSchema: z.number() });
const ok: CheckedEntry<typeof numbered> = numbered;
// @ts-expect-error Workflow inputs may not be adapted by the manifest.
const invalid: CheckedEntry<
  typeof numbered,
  { text: string },
  (value: { text: string }) => Promise<number>
> = numbered;
void [invalid, ok];

const first = workflow(numbers).step("increment", increment);
const next = code({ fn: (value: { data: number }) => value.data + 1 });
first.step("again", increment);
first.step("map", next, { input: (data) => ({ data }) });
first.step("check", increment, {
  input: {
    schema: z.object({ data: z.number() }).transform((x) => x.data),
    transform: (data) => ({ data }),
  },
});
// @ts-expect-error Business values have no implicit data field.
first.step("bad", next);
first.step("badMap", increment, {
  // @ts-expect-error Input mapping must produce a number.
  input: { transform: (data) => String(data) },
});
// @ts-expect-error The output schema must accept the raw result.
first.step("badOutput", increment, { output: { schema: z.string() } });

const branch = workflow(numbers)
  .step("choose", increment, {
    output: (n) =>
      n > 0 ? { kind: "positive", value: "ok" } : { kind: "other", value: n },
    route: { by: "kind", cases: { positive: "end", other: "other" } },
  })
  .step("other", increment, { input: (v) => v.value });
// @ts-expect-error The skipped branch sends a string to the final Step.
branch.step("end", increment);
branch
  .step("end", increment, {
    input: (value) => (typeof value === "number" ? value : value.value.length),
  })
  .build();
// @ts-expect-error The transform must accept both possible result types.
branch.step("end", increment, { input: (value: number) => value });

const adaptedCheck: CheckedEntry<typeof adapted> = adapted;
const transformed = workflow({ ...numbers, inputSchema: z.string() })
  .step("first", increment, {
    input: { transform: (_, view) => view.input.length },
  })
  .build();
const firstCheck: CheckedEntry<typeof transformed> = transformed;
void [adaptedCheck, firstCheck];

workflow(numbers).step("wrongRoute", increment, {
  // @ts-expect-error A known route name must appear in the routing table.
  route: { select: () => "missing" as const, cases: { skip: "end" } },
});
first.step(
  "invalidCodeSchema",
  // @ts-expect-error The default output schema cannot return a non-JSON Date.
  code({
    fn: () => "today",
    outputSchema: z.string().transform(() => new Date()),
  }),
);
// @ts-expect-error The selected target may be incompatible with the direct predecessor.
first.step("union", Math.random() ? next : increment);
