import { z } from "zod";
import { agent, code, outcome, workflow } from "../../src/index.ts";
import type { CheckedEntry, JsonValue } from "../../src/framework.ts";

const schema = z.json();
const echo = code({ inputSchema: schema, fn: (value) => value });
const entry: CheckedEntry<typeof echo, z.output<typeof schema>> = echo;
const reader = code({
  fn: async (_, context) => (await context.storage.get("saved")) ?? null,
});
const stored: CheckedEntry<typeof reader> = reader;
agent({ instructions: "Return a JSON value.", resultSchema: schema });
workflow({ inputSchema: z.string(), outputSchema: z.string() })
  .step("echo", echo, { output: String })
  .build();

const annotated = outcome({ summary: "Matched", data: { count: 0 } });
const count: number = annotated.data.count;
// @ts-expect-error A callable is not JSON data.
outcome({ summary: "Invalid data", data: { callback: () => count } });
outcome({
  summary: "Invalid location",
  // @ts-expect-error Item locations must be strings.
  items: [{ label: "File", text: "PDF", path: {} }],
});

const date = code({ fn: (): JsonValue | Date => new Date() });
// @ts-expect-error A recursive JSON union does not make a Date result valid.
const invalidDate: CheckedEntry<typeof date> = date;
const callable = code({ fn: (): JsonValue | (() => void) => () => {} });
// @ts-expect-error A recursive JSON union does not make a function result valid.
const invalidFunction: CheckedEntry<typeof callable> = callable;
const requiredUndefined = code({ fn: () => ({ value: undefined }) });
// @ts-expect-error A required undefined property is not JSON data.
const invalidUndefined: CheckedEntry<typeof requiredUndefined> =
  requiredUndefined;
agent({
  instructions: "An invalid branch cannot cross the result boundary.",
  // @ts-expect-error Every result branch must be JSON data.
  resultSchema: z.union([schema, z.date()]),
});
agent({
  instructions: "A top-level absent result is not JSON.",
  // @ts-expect-error Structured Agent results cannot be undefined.
  resultSchema: schema.optional(),
});
void [entry, stored, invalidDate, invalidFunction, invalidUndefined];
