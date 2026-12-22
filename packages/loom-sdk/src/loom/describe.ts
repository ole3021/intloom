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
  type LoomArtifact,
  type RecordedModelPurpose,
  compiledToolSchema,
} from "./compiled.ts";
import { loomInputSchema } from "./input.ts";
import type { readDefinition } from "./read.ts";

const thinkingModels = {
  low: "thinkingLow",
  medium: "thinkingMedium",
  high: "thinkingHigh",
} as const;

export function modelPurpose(
  thinking: AgentDefinition["thinking"],
): RecordedModelPurpose {
  return thinking === undefined ? "default" : thinkingModels[thinking];
}

// Zod projects defaults and catch values by invoking their factories. For
// structural metadata only the wrapped input shape and optionality matter.
export function projectInputSchema(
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
): LoomArtifact["definition"]["input"] {
  const kind = schema ? "custom" : "default";
  try {
    const hint = projectInputSchema(schema ?? loomInputSchema, "draft-2020-12");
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
  definition: LoomArtifact["definition"];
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
              ? projectInputSchema(tool.inputSchema)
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
    const purpose = agent.modelPurpose ?? modelPurpose(agent.thinking);
    models.add(purpose);
    const value =
      options?.reasoningEffort ?? agent.modelOptions?.reasoningEffort;
    return {
      modelPurpose: purpose,
      ...(agent.ask && { ask: true }),
      ...(value && {
        suggestion: { source: options ? "step" : "agent", value },
      }),
    };
  }
  const entryAgent =
    entry.kind === "agent" ? describeAgent(entry.value) : undefined;
  const steps =
    entry.kind === "workflow"
      ? entry.value.steps.map(({ name, exec, next, modelOptions }) => {
          return {
            name,
            kind: exec?.kind ?? ("ask" as const),
            ...(exec?.kind === "agent" && {
              agent: describeAgent(exec, name, modelOptions),
            }),
            ...(next && { next }),
          };
        })
      : undefined;
  return {
    definition: {
      input: {
        ...describeInput(inputSchema),
        ...(entry.entry?.inputDescription && {
          display: entry.entry.inputDescription,
        }),
      },
      ...(entry.entry?.toEntryOutput && { toEntryOutput: true }),
      requiredModels: [...models],
      ...(entryAgent && { entryAgent }),
      ...(steps && { steps }),
    },
    ...((tools.entry || tools.steps) && { tools }),
  };
}

export function describeBoundDefinition(
  entry: Extract<ReturnType<typeof readDefinition>, { ok: true }>,
  inputSchema: z.ZodType | undefined,
  expected: LoomArtifact["definition"],
) {
  const actual = describeDefinition(entry, inputSchema);
  // Older builds only recorded requiredModels. Never hide a new suggestion
  // from the host's strict comparison against the selected build.
  if (!expected.entryAgent && !expected.steps?.some((step) => step.agent)) {
    if (!actual.definition.entryAgent?.suggestion)
      delete actual.definition.entryAgent;
    for (const step of actual.definition.steps ?? [])
      if (!step.agent?.suggestion) delete step.agent;
  }
  return actual;
}
