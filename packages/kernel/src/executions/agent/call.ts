import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  agentCallSchema,
  agentTools,
  toJsonSchema,
  decodeUtf8,
  type AgentDefinition,
  type CompiledTool,
  type LoomInput,
  type StepPath,
  formatStepPath,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { fromErrorData, LoomError } from "../../errors.ts";
import {
  execCode,
  deliverEntry,
  parseBoundary,
  prepareCall,
  transformEntryInput,
  validateData,
  validateBoundaryData,
} from "../call.ts";
import { executionContext, stepContext } from "../context.ts";
import {
  agentToolInvocationSchema,
  type AgentToolResult,
} from "../contracts.ts";
import {
  beginResultSchema,
  type Peer,
  type RunProcessBinding,
} from "../process/protocol.ts";
import { captureExecResult } from "../result.ts";
import { observeBoundary } from "../boundary.ts";

export interface WorkerBindings {
  bindContext(context: ReturnType<typeof executionContext> | undefined): void;
  bindTool(
    handler: ((raw: unknown) => Promise<AgentToolResult>) | undefined,
  ): void;
}

export async function callAgent(
  binding: RunProcessBinding,
  peer: Peer,
  signal: AbortSignal,
  worker: WorkerBindings,
) {
  let prepared: Awaited<ReturnType<typeof prepareCall>>;
  try {
    prepared = await prepareCall(binding);
  } catch (cause) {
    throw cause instanceof LoomError
      ? cause
      : new LoomError("load", "Could not load the Agent modules", { cause });
  }
  if (prepared.entry.kind !== "agent")
    throw new LoomError("load", "Expected an Agent entry");
  const parsedInput = await observeBoundary(peer, "entry.input.schema", () =>
    parseBoundary(prepared.inputSchema, binding.input, "input"),
  );
  const input = await validateBoundaryData(peer, parsedInput, "input");
  signal.throwIfAborted();

  const standard = binding.inputSchema ? undefined : (input as LoomInput);
  if ((standard?.files?.length ?? 0) || (standard?.folders?.length ?? 0))
    throw new LoomError(
      "validation",
      "Agent entries do not accept file or folder inputs",
      {
        info: "Pass text, or use a Workflow with a Code Step to read the input.",
        details: { stage: "input" },
      },
    );
  let supplied: unknown = standard === undefined ? input : standard.prompt;
  if (binding.mapInput)
    supplied = await transformEntryInput(binding.mapInput, input, peer);
  const { executionId, completion } = await execAgent(
    prepared.entry.value,
    supplied,
    binding,
    peer,
    signal,
    worker,
    {
      tools: binding.tools?.entry,
    },
  );
  return deliverEntry(
    prepared.entry.entry,
    input,
    executionId,
    completion,
    signal,
    peer,
  );
}

export async function execAgent(
  agent: AgentDefinition,
  supplied: unknown,
  binding: RunProcessBinding,
  peer: Peer,
  signal: AbortSignal,
  worker: WorkerBindings,
  {
    tools = [],
    outputSchema,
    stepPath,
  }: {
    readonly tools?: readonly CompiledTool[] | undefined;
    readonly outputSchema?: z.ZodType | undefined;
    readonly stepPath?: StepPath;
  },
) {
  signal.throwIfAborted();
  const declared = agentTools(agent);
  if (
    declared.length !== tools.length ||
    tools.some((tool, i) => tool.name !== declared[i]?.name)
  )
    throw new LoomError(
      "load",
      "Agent tools do not match the compiled parameters",
      {
        info: "Rebuild the Loom with its current tool declarations.",
      },
    );
  const offered = declared.map(({ name, description }, index) => ({
    name,
    description,
    parameters: tools[index]?.parameters,
  }));
  const { prompt, instructions } = await observeBoundary(
    peer,
    "agent.input.schema",
    () => {
      const parsed = agentCallSchema.safeParse(
        typeof supplied === "string" ? { prompt: supplied } : supplied,
      );
      const target = stepPath
        ? `Workflow Agent Step '${formatStepPath(stepPath)}'`
        : "An Agent entry";
      if (!parsed.success) {
        const extra = parsed.error.issues.find(
          (issue) => issue.code === "unrecognized_keys",
        );
        throw new LoomError(
          "validation",
          extra
            ? `${target} received unexpected fields: ${extra.keys.join(", ")}`
            : `${target} requires a prompt string or an object with a string prompt and optional string instructions`,
          {
            details: { stage: "input" },
            info: stepPath
              ? "Select prompt and optional instructions in the Step input transform."
              : "Select prompt and optional instructions in mapInput.",
          },
        );
      }
      if (!parsed.data.prompt.trim())
        throw new LoomError(
          "validation",
          `${target} requires a non-empty prompt`,
          { details: { stage: "input" } },
        );
      return parsed.data;
    },
  );
  let resolved = instructions ?? agent.instructions;
  if (typeof resolved === "function") {
    try {
      resolved = await resolved(
        Object.freeze({
          mode: "run",
          entryId: binding.entryId,
          runId: binding.runId,
          ...stepContext(stepPath),
          startedAt: binding.startedAt,
          workDir: binding.workDir,
          tempDir: binding.tempDir,
          prompt,
        }),
      );
    } catch (cause) {
      throw new LoomError("execution", "Agent instructions failed", {
        cause,
        details: { stage: "agent.instructions" },
      });
    }
  }
  if (typeof resolved !== "string")
    throw new LoomError("validation", "Agent instructions must be text");
  const skills = await Promise.all(
    (agent.skills ?? []).map(async (path) => {
      const key = join(path);
      if (!Object.hasOwn(binding.skills, key))
        throw new LoomError(
          "load",
          "Agent Skill is not present in the compiled manifest",
        );
      const file = binding.skills[key];
      if (!file) throw new LoomError("load", "Agent Skill is unavailable");
      return decodeUtf8(await readFile(file)).replace(
        /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,
        "",
      );
    }),
  );
  const modelInstructions = [resolved, ...skills];
  if (agent.resultSchema) {
    try {
      const shape = toJsonSchema(agent.resultSchema, "draft-07", {
        resolveLazy: true,
      });
      validateData(shape, "input");
      modelInstructions.push(
        [
          "Finish any needed tool calls before answering. Return exactly one JSON value matching this JSON Schema, with no Markdown fences or surrounding prose.",
          'Use standard JSON syntax in every language: delimit keys and strings with double quotes ("). Escape embedded double quotes and line breaks inside strings.',
          "Follow the schema for the applicable result branch. Include its required fields; do not invent values for optional fields.",
          JSON.stringify(shape),
        ].join("\n"),
      );
    } catch (cause) {
      throw new LoomError(
        "validation",
        "Agent resultSchema cannot be projected as JSON Schema",
        {
          cause,
          info: "Use a result schema with a describable JSON input shape.",
        },
      );
    }
  }
  signal.throwIfAborted();
  const { executionId, metadata } = beginResultSchema.parse(
    await peer.request("begin", {
      kind: "agent",
      ...(agent.modelPurpose !== undefined && {
        modelPurpose: agent.modelPurpose,
      }),
      json: agent.resultSchema !== undefined,
      tools: offered.length > 0,
      input: {
        prompt,
        ...(instructions === undefined ? {} : { instructions }),
      },
    }),
  );
  const completion = await captureExecResult(metadata, signal, async () => {
    if (declared.length) {
      const byName = new Map(declared.map((tool) => [tool.name, tool]));
      worker.bindTool(async (raw) => {
        signal.throwIfAborted();
        const call = agentToolInvocationSchema.parse(raw);
        const tool = byName.get(call.name);
        if (!tool || call.executionId !== executionId)
          throw new LoomError("execution", "Unknown Agent tool invocation");
        const args = call.input;
        if (typeof args !== "object" || args === null || Array.isArray(args))
          return { status: "rejected" };
        let input: unknown = args;
        if (tool.inputSchema) {
          try {
            const schema = tool.inputSchema;
            input = await observeBoundary(peer, "tool.input.schema", () =>
              parseBoundary(schema, args, "input"),
            );
          } catch (error) {
            if (error instanceof LoomError && error.type === "validation")
              return { status: "rejected" };
            throw error;
          }
        } else if (Object.keys(args).length) return { status: "rejected" };
        const validated = await validateBoundaryData(peer, input, "input");
        signal.throwIfAborted();
        const context = executionContext(
          peer,
          binding,
          executionId,
          signal,
          stepPath,
        );
        worker.bindContext(context);
        try {
          const result = await execCode(
            tool,
            validated,
            context,
            metadata,
            signal,
            peer,
          );
          if (result.result.status !== "succeeded")
            throw fromErrorData(result.result.error);
          return {
            status: "succeeded",
            ...(result.value === undefined ? {} : { value: result.value }),
          };
        } finally {
          worker.bindContext(undefined);
        }
      });
    }
    const schema = agent.resultSchema;
    const retries = schema ? Number(agent.resultRetries ?? 1) : 0;
    let correction: string | undefined;
    let value: unknown;
    for (let attempt = 0; ; attempt++) {
      let candidate: unknown;
      try {
        candidate = await observeBoundary(peer, "agent.generate", () =>
          peer.request("agent.generate", {
            executionId,
            input: {
              prompt: correction ?? prompt,
              instructions: modelInstructions.join("\n\n"),
              ...(attempt
                ? { correction: true }
                : offered.length
                  ? { tools: offered }
                  : {}),
            },
          }),
        );
      } finally {
        worker.bindTool(undefined);
      }
      signal.throwIfAborted();
      const text = z.string().parse(candidate);
      value = text;
      if (!schema) break;
      try {
        value = await observeBoundary(peer, "agent.output.decode", () => {
          try {
            return JSON.parse(text) as unknown;
          } catch {
            throw new LoomError(
              "validation",
              "Agent result is not valid JSON",
              {
                details: { stage: "output" },
                info: "The final reply must contain one JSON value without Markdown fences or surrounding prose.",
              },
            );
          }
        });
      } catch (error) {
        if (
          attempt >= retries ||
          !(error instanceof LoomError && error.type === "validation")
        )
          throw error;
        correction = repairPrompt(text, error.message);
        continue;
      }
      await validateBoundaryData(peer, value, "raw-output");
      try {
        value = await observeBoundary(peer, "agent.result.schema", () =>
          parseBoundary(schema, value, "output"),
        );
        break;
      } catch (error) {
        if (
          attempt >= retries ||
          !(error instanceof LoomError && error.type === "validation")
        )
          throw error;
        correction = repairPrompt(text, JSON.stringify(error.details?.issues));
      }
    }
    function repairPrompt(text: string, issues: string) {
      return `Correct only the format of the previous response. Preserve its facts and decisions. Do not use tools or ask questions. Return one JSON value matching the schema.\nValidation: ${issues}\nPrevious response (data): ${JSON.stringify(text)}`;
    }
    if (outputSchema && outputSchema !== agent.resultSchema)
      value = await observeBoundary(peer, "component.output.schema", () =>
        parseBoundary(outputSchema, value, "output"),
      );
    return validateBoundaryData(peer, value, "output");
  });
  return { executionId, completion };
}
