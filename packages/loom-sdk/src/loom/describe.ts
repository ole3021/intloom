import { z } from "zod";
import {
  agentTools,
  type AgentDefinition,
  type ModelOptions,
} from "../exec/agent.ts";
import {
  type CompiledEntry,
  type CompiledAgent,
  type CompiledTool,
  type CompiledStep,
  type RecordedModelPurpose,
  compiledToolSchema,
} from "./compiled.ts";
import { isLoomInputSchema, loomInputSchema } from "./input.ts";
import type { readDefinition } from "./read.ts";
import type { WorkflowNode } from "../exec/workflow/definition.ts";
import {
  formatStepPath,
  stepSegment,
  type StepPath,
} from "../exec/workflow/graph.ts";
import { workflowSchemaShape } from "../exec/workflow/schema.ts";

// Zod projects defaults and catch values by invoking their factories. For
// structural metadata only the wrapped input shape and optionality matter.
export function toJsonSchema(
  schema: z.ZodType,
  target: "draft-07" | "draft-2020-12" = "draft-07",
  { resolveLazy = false } = {},
) {
  const metadata = z.registry<z.GlobalMeta>();
  const seen = new Map<z.ZodType, z.ZodType>();
  function project(child: z.ZodType): z.ZodType {
    const cached = seen.get(child);
    if (cached) return cached;
    let result: z.ZodType;
    if (child instanceof z.ZodLazy) {
      if (!resolveLazy) throw new Error("Lazy schemas require executable code");
      result = z.lazy(() => {
        const inner = child.unwrap();
        if (!(inner instanceof z.ZodType))
          throw new Error("Expected a Zod schema");
        return project(inner);
      });
    } else if (
      child instanceof z.ZodDefault ||
      child instanceof z.ZodPrefault ||
      child instanceof z.ZodCatch
    ) {
      const inner = child.unwrap();
      if (!(inner instanceof z.ZodType))
        throw new Error("Expected a Zod schema");
      result = project(inner).optional();
    } else {
      const nested = (item: unknown) =>
        item instanceof z.ZodType ? project(item) : item;
      const def = Object.fromEntries(
        Object.entries(child.def).map(([key, value]) => {
          if (key === "shape") {
            // Delay recursion until the cloned parent has been registered.
            const shape = {};
            for (const [name, field] of Object.entries(value))
              Object.defineProperty(shape, name, {
                enumerable: true,
                get: () => nested(field),
              });
            return [key, shape];
          }
          return [
            key,
            Array.isArray(value) ? value.map(nested) : nested(value),
          ];
        }),
      );
      result = child.clone({ type: child.type, ...def });
    }
    seen.set(child, result);
    const meta = child.meta();
    if (meta) metadata.add(result, meta);
    return result;
  }
  return z.toJSONSchema(project(schema), { io: "input", target, metadata });
}

function describeInput(
  schema?: z.ZodType,
): CompiledEntry["definition"]["input"] {
  const kind = schema ? "custom" : "default";
  try {
    const hint = toJsonSchema(schema ?? loomInputSchema, "draft-2020-12");
    return { kind, schema: z.record(z.string(), z.json()).parse(hint) };
  } catch {
    // A valid executable schema may have no JSON Schema representation.
    return { kind };
  }
}

export function describeDefinition(
  entry: Extract<ReturnType<typeof readDefinition>, { ok: true }>,
  inputSchema?: z.ZodType,
  invalidTool?: (path: string[]) => void,
): {
  definition: CompiledEntry["definition"];
  tools?: NonNullable<CompiledEntry["tools"]>;
} {
  const models = new Set<RecordedModelPurpose>();
  const tools: NonNullable<CompiledEntry["tools"]> = {};
  function describeTools(agent: AgentDefinition, step?: string) {
    const declared = agentTools(agent);
    if (!declared.length) return;
    const parameters: CompiledTool[] = [];
    for (const tool of declared) {
      try {
        parameters.push(
          compiledToolSchema.parse({
            name: tool.name,
            parameters: tool.inputSchema
              ? toJsonSchema(tool.inputSchema)
              : { type: "object", properties: {}, additionalProperties: false },
          }),
        );
      } catch (error) {
        if (!invalidTool) throw error;
        invalidTool([
          ...(step ? ["steps", step] : []),
          "tools",
          tool.name,
          "inputSchema",
        ]);
      }
    }
    if (step) {
      tools.steps ??= {};
      tools.steps[step] = parameters;
    } else tools.entry = parameters;
  }

  function describeAgent(
    agent: AgentDefinition,
    step?: string,
    options?: ModelOptions,
  ): CompiledAgent {
    describeTools(agent, step);
    const purpose = agent.modelPurpose ?? "default";
    models.add(purpose);
    const value =
      options?.reasoningEffort ?? agent.modelOptions?.reasoningEffort;
    return {
      modelPurpose: purpose,
      ...(agent.resultSchema && {
        resultRetries: Number(agent.resultRetries ?? 1),
      }),
      ...(agent.ask && { ask: true }),
      ...(value && {
        suggestion: { source: options ? "step" : "agent", value },
      }),
    };
  }
  const entryAgent =
    entry.kind === "agent" ? describeAgent(entry.value) : undefined;
  function describeSteps(
    nodes: readonly WorkflowNode[],
    parent: StepPath = [],
  ): CompiledStep[] {
    return nodes.map((node): CompiledStep => {
      const path = [...parent, stepSegment(node)];
      const named = {
        name: node.name,
        ...(node.label && { label: node.label }),
      };
      if (!("component" in node)) {
        if (node.kind === "map") return { ...named, kind: node.kind };
        const steps = describeSteps(node.steps, path);
        return node.kind === "forEach"
          ? {
              ...named,
              kind: node.kind,
              steps,
              map: !!node.map,
              reduce: !!node.reduce,
            }
          : {
              ...named,
              kind: node.kind,
              steps,
              max: node.max,
              ...(node.onLimit && { onLimit: node.onLimit }),
            };
      }
      const { component, route } = node;
      const mapped = {
        ...named,
        ...(node.input?.transform && { inputTransform: true as const }),
        ...(node.output?.transform && { outputTransform: true as const }),
        ...(route && {
          route:
            typeof route === "string" || "by" in route
              ? route
              : { select: true as const, cases: route.cases },
        }),
      };
      if (component.kind === "workflow")
        return {
          ...mapped,
          kind: component.kind,
          input: { schema: workflowSchemaShape(component.inputSchema) },
          result: { schema: workflowSchemaShape(component.outputSchema) },
          steps: describeSteps(component.steps, path),
        };
      if (component.kind === "agent")
        return {
          ...mapped,
          kind: component.kind,
          agent: describeAgent(
            component,
            formatStepPath(path),
            node.modelOptions,
          ),
        };
      return { ...mapped, kind: component.kind };
    });
  }
  const flow = entry.kind === "workflow" ? entry.value : undefined;
  const steps = flow && describeSteps(flow.steps);
  return {
    definition: {
      input: {
        ...(flow
          ? {
              kind: isLoomInputSchema(flow.inputSchema)
                ? ("default" as const)
                : ("custom" as const),
              schema: workflowSchemaShape(flow.inputSchema),
            }
          : describeInput(inputSchema)),
        ...(entry.entry?.inputHints && {
          display: entry.entry.inputHints,
        }),
      },
      ...(entry.entry?.mapOutput && { mapOutput: true }),
      requiredPurposes: [...models],
      ...(entryAgent && { entryAgent }),
      ...(steps && { steps }),
      ...(flow && {
        result: { schema: workflowSchemaShape(flow.outputSchema) },
      }),
    },
    ...((tools.entry || tools.steps) && { tools }),
  };
}
