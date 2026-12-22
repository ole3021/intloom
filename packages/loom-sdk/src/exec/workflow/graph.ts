import { z } from "zod";

export const workflowStepNameSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9]*$/,
    "Use ASCII letters and digits, starting with a letter. Use label for display text.",
  );
export const endWorkflow = "[END_WORKFLOW]";
export const loopControls = ["[CONTINUE]", "[BREAK]"] as const;
const target = z.union([
  workflowStepNameSchema,
  z.literal(endWorkflow),
  z.enum(loopControls),
]);
const cases = z
  .record(z.string().min(1), target)
  .refine(
    (table) => Object.keys(table).length > 0,
    "Declare at least one route case",
  );
export function routeSchema<Select extends z.ZodType>(select: Select) {
  return z.union([
    target,
    z.strictObject({ by: z.string().min(1), cases }),
    z.strictObject({ select, cases }),
  ]);
}

const name = workflowStepNameSchema;
export const stepPathSchema = z
  .array(
    z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("step"), name }),
        z.strictObject({ kind: z.literal("workflow"), name }),
        z.strictObject({
          kind: z.literal("loop"),
          name,
          index: z.int().nonnegative().exactOptional(),
        }),
      ])
      .readonly(),
  )
  .min(1)
  .readonly();
export type StepPath = z.infer<typeof stepPathSchema>;

export function formatStepPath(
  path: StepPath,
  mode: "static" | "runtime" = "runtime",
) {
  return path
    .map((part) =>
      mode === "runtime" && part.kind === "loop" && part.index !== undefined
        ? `${part.name}[${part.index}]`
        : part.name,
    )
    .join(".");
}

interface Node<T> {
  readonly name: string;
  readonly kind?: string;
  readonly steps?: readonly T[];
  readonly component?: { readonly kind: string; readonly steps?: readonly T[] };
}

export function stepSegment<T extends Node<T>>(node: T): StepPath[number] {
  const kind = node.component?.kind ?? node.kind;
  return {
    kind:
      kind === "workflow"
        ? "workflow"
        : kind === "repeat" || kind === "forEach"
          ? "loop"
          : "step",
    name: node.name,
  };
}

export function* walkWorkflow<T extends Node<T>>(
  steps: readonly T[],
  parent: StepPath = [],
): Generator<{ node: T; path: StepPath }> {
  for (const node of steps) {
    const path = [...parent, stepSegment(node)];
    yield { node, path };
    const children = node.component?.steps ?? node.steps;
    if (children) yield* walkWorkflow(children, path);
  }
}

export function workflowNodeAt<T extends Node<T>>(
  steps: readonly T[],
  path: StepPath,
): T | undefined {
  let node: T | undefined;
  for (const part of path) {
    node = steps.find((step) => step.name === part.name);
    if (!node || stepSegment(node).kind !== part.kind) return;
    steps = node.component?.steps ?? node.steps ?? [];
  }
  return node;
}

interface GraphNode extends Node<GraphNode> {
  readonly route?:
    | string
    | { readonly cases: Readonly<Record<string, string>> }
    | undefined;
  readonly onLimit?: string | undefined;
}

export function checkWorkflowGraph(
  steps: readonly GraphNode[],
  ctx: z.RefinementCtx,
  visible = new Set<string>(),
  prefix: (string | number)[] = [],
  inLoop = false,
) {
  const positions = new Map(steps.map(({ name }, index) => [name, index]));
  const scope = new Set(visible);
  for (const [index, node] of steps.entries()) {
    const path = [...prefix, "steps", index];
    if (scope.has(node.name))
      ctx.addIssue({
        code: "custom",
        path: [...path, "name"],
        message: `Duplicate step '${node.name}' or shadowed outer name`,
      });
    function checkTarget(destination: string, field: string[]) {
      if ((positions.get(destination) ?? -1) <= index)
        ctx.addIssue({
          code: "custom",
          path: [...path, ...field],
          message: `Target '${destination}' must name a later step in this Workflow scope`,
        });
    }
    if (node.onLimit) checkTarget(node.onLimit, ["onLimit"]);
    const route = node.route;
    if (route) {
      for (const [key, destination] of typeof route === "string"
        ? [["", route] as const]
        : Object.entries(route.cases)) {
        if (
          destination === endWorkflow ||
          (inLoop && loopControls.some((c) => c === destination))
        )
          continue;
        checkTarget(destination, key ? ["route", "cases", key] : ["route"]);
      }
    }
    if (node.steps) {
      if (node.kind === "workflow")
        checkWorkflowGraph(node.steps, ctx, new Set(), path);
      else checkWorkflowGraph(node.steps, ctx, scope, path, true);
    }
    scope.add(node.name);
  }
}
