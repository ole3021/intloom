import {
  code,
  entry,
  workflow,
  outcome,
  outcomeSchema,
  type WorkflowInput,
  type WorkflowOutput,
} from "../../src/index.ts";
import { z } from "../../src/zod.ts";

const number = z.number();
const count = { inputSchema: number, outputSchema: number };
// @ts-expect-error Both schemas are required.
workflow();
// @ts-expect-error The positional constructor is no longer supported.
workflow(number);
// @ts-expect-error No implicit output contract.
workflow({ inputSchema: number });
// @ts-expect-error No implicit input contract.
workflow({ outputSchema: number });
// @ts-expect-error No extra fields.
workflow({ ...count, name: "ignored" });
// @ts-expect-error Invalid technical name.
workflow(count).map("not_valid", (x) => x);
// @ts-expect-error Leading digit.
workflow(count).map("3more", (x) => x);
// @ts-expect-error Map is synchronous.
workflow(count).map("wait", async (x) => x);
// @ts-expect-error Missing result on one path.
workflow(count).map("check", (n) => {
  if (n) return 1;
});
// @ts-expect-error Mismatched terminal result.
workflow(count)
  .map("convert", (n) => String(n))
  .build();
const id = code({ fn: (n: number) => n });
const child = workflow(count)
  .map("copy", (x) => x)
  .step("inc", id, { output: (n) => n + 1 })
  .build();
type In = WorkflowInput<typeof child>;
type Out = WorkflowOutput<typeof child>;
const n: In = 42;
const result: Out = n;
void result;
// @ts-expect-error The Workflow publishes its declared output.
const bad: Out = "42";
void bad;
entry({ component: child });
workflow(count).step("call", child).step("another", child).build();
workflow(count)
  .map("text", (n) => String(n))
  // @ts-expect-error A child accepts only a number.
  .step("call", child);
workflow(count)
  .step("call", child, {
    input: { transform: (n) => `${n}`, schema: z.string().transform(Number) },
    output: {
      schema: z.number().transform(String),
      transform: (s) => s.length,
    },
  })
  .build();
const choose = code({
  fn: (n: number) =>
    n > 0
      ? { kind: "ok" as const, n }
      : { kind: "review_failed" as const, message: "failed" },
});
workflow(count)
  .step("check", choose, {
    route: { by: "kind", cases: { ok: "pass", review_failed: "explain" } },
  })
  .step("pass", id, { input: (value) => value.n, route: "[END_WORKFLOW]" })
  .map("explain", (value) => value.message.length)
  .build();
workflow(count).step("check", choose, {
  // @ts-expect-error All business cases must have a destination.
  route: { by: "kind", cases: { ok: "pass" } },
});
workflow(count).step("check", choose, {
  // @ts-expect-error An extra case is a typo.
  route: {
    by: "kind",
    cases: { ok: "pass", review_failed: "end", extra: "end" },
  },
});
// @ts-expect-error Early exits must also match the declared output.
workflow(count)
  .step("check", choose, {
    route: {
      by: "kind",
      cases: { ok: "pass", review_failed: "[END_WORKFLOW]" },
    },
  })
  .map("pass", (value) => value.n)
  .build();
const selected = workflow(count).step("check", choose, {
  route: {
    select: (value) => (value.kind === "ok" ? "a" : "b"),
    cases: { a: "pass", b: "explain" },
  },
});
selected.map("pass", (value) => {
  // @ts-expect-error The selector does not narrow a discriminated union.
  const n: number = value.n;
  return n;
});
// @ts-expect-error No loop scope.
workflow(count).step("bad", id, { route: "[BREAK]" });
// @ts-expect-error A target has to exist.
workflow(count).step("end", id, { route: "unknown" }).build();
// @ts-expect-error A step cannot route back to itself.
workflow(count).step("end", id, { route: "end" }).build();
// @ts-expect-error An earlier sibling cannot be a target.
workflow(count).step("first", id).step("last", id, { route: "first" }).build();
// @ts-expect-error An empty input mapping has neither a schema nor a transform.
workflow(count).step("read", id, { input: {} });
// @ts-expect-error An empty output mapping is not a conversion.
workflow(count).step("read", id, { output: {} });
const status = code({
  fn: (n: number) =>
    n > 0
      ? { status: 200 as const, n }
      : { status: 404 as const, message: "missing" },
});
workflow(count)
  .step("read", status, {
    route: { by: "status", cases: { 200: "pass", 404: "explain" } },
  })
  .step("pass", id, { input: (value) => value.n, route: "[END_WORKFLOW]" })
  .map("explain", (value) => value.message.length)
  .build();
const first = workflow({ inputSchema: z.array(number), outputSchema: number })
  .map("read", (items) => items[0] ?? 0)
  .build();
workflow(count)
  .map("array", (value) => [value] as const)
  .step("choose", first)
  .build();
workflow({ ...count, outputSchema: z.null() })
  .step("save", code({ fn: () => null }))
  .build();
workflow({
  ...count,
  outputSchema: outcomeSchema(z.strictObject({ count: number })),
})
  .map("finish", (count) => outcome({ summary: "Ready", data: { count } }))
  .build();
