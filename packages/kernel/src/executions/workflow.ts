import {
  askInputSchema,
  askRequestSchema,
  createAnswerSchema,
  describeQuestion,
  formatStepPath,
  stepSegment,
  type JsonValue,
  type StepPath,
  type WorkflowDefinition,
  type WorkflowStep,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { fromErrorData, LoomError } from "../errors.ts";
import {
  workflowProgressSchema,
  type WorkflowCommit,
  type WorkflowProgress,
} from "../runs/contracts.ts";
import { advanceWorkflow } from "../runs/projection.ts";
import { advanceLoop, freezeView } from "./loop.ts";
import { execAgent, type WorkerBindings } from "./agent/call.ts";
import {
  execCode,
  parseBoundary,
  prepareCall,
  validateData,
  validateBoundaryData,
} from "./call.ts";
import { executionContext } from "./context.ts";
import { observeBoundary } from "./boundary.ts";
import type { ExecutionResult, InvocationResult } from "./contracts.ts";
import { getRuntimeInfo } from "./runtime-info.ts";
import {
  beginResultSchema,
  type Peer,
  type RunProcessBinding,
} from "./process/protocol.ts";

// A loop inherits the visible results of its parent. A call starts an
// independent Workflow scope and exposes only the declared input.
function position(
  root: WorkflowDefinition,
  progress: WorkflowProgress,
  path: StepPath,
) {
  let workflow = root;
  let depth = 0;
  let nodes = root.steps;
  let input = progress.input;
  let steps = progress.steps;
  let previous = progress.previous;
  let before = previous ? steps[previous] : input;
  let loop:
    | { index: number; input: JsonValue; total?: number; max?: number }
    | undefined;
  for (const [i, part] of path.slice(0, -1).entries()) {
    const parent = nodes.find((node) => node.name === part.name);
    const frame = progress.stack[i];
    if (!parent || !frame) throw new Error("Missing Workflow scope");
    if (
      frame.kind === "workflow" &&
      "component" in parent &&
      parent.component.kind === "workflow"
    ) {
      workflow = parent.component;
      depth = i + 1;
      nodes = workflow.steps;
      input = frame.input;
      steps = frame.steps;
      before = input;
      loop = undefined;
    } else if (frame.kind === "loop" && "steps" in parent) {
      nodes = parent.steps;
      const { index, total, max } = frame.position;
      if (total !== undefined)
        before = Array.isArray(before) ? before[index] : undefined;
      else if (index > 0) before = frame.aggregate;
      if (before === undefined) throw new Error("Missing loop input");
      loop = {
        index,
        input: before,
        ...(max !== undefined && { max }),
        ...(total !== undefined && { total }),
      };
      steps = { ...steps, ...frame.steps };
    } else throw new Error("Workflow stack does not match its build");
    previous = frame.previous;
    if (previous) before = frame.steps[previous];
  }
  const name = path.at(-1)?.name;
  const index = nodes.findIndex((node) => node.name === name);
  const node = nodes[index];
  if (!node || before === undefined)
    throw new LoomError(
      "load",
      `Workflow Step '${formatStepPath(path)}' is not in this build`,
    );
  const view = freezeView({
    name: node.name,
    input,
    steps,
    loop,
    ...(previous && { previous: { name: previous } }),
  });
  return {
    workflow,
    depth,
    nodes,
    node,
    index,
    view,
    before: freezeView(before),
  };
}

type View = ReturnType<typeof position>["view"];

function routeTo(route: WorkflowStep["route"], value: JsonValue, view: View) {
  if (typeof route === "string" || route === undefined) return route;
  let key: unknown;
  if ("select" in route) {
    const { select } = route;
    key = select(freezeView(value) as never, view as never);
  } else if (
    value !== null &&
    typeof value === "object" &&
    Object.hasOwn(value, route.by)
  ) {
    key = (value as Record<string, JsonValue>)[route.by];
    if (typeof key === "number" || typeof key === "boolean") key = String(key);
  }
  if (typeof key === "string" && Object.hasOwn(route.cases, key))
    return route.cases[key];
  throw new LoomError(
    "validation",
    `No matching route in Step '${view.name}'`,
    { details: { stage: "step.route" } },
  );
}

export async function callWorkflow(
  binding: RunProcessBinding,
  peer: Peer,
  signal: AbortSignal,
  worker: WorkerBindings,
): Promise<ExecutionResult | undefined> {
  let prepared: Awaited<ReturnType<typeof prepareCall>>;
  try {
    prepared = await prepareCall(binding);
  } catch (cause) {
    throw cause instanceof LoomError
      ? cause
      : new LoomError("load", "Could not load the Workflow modules", { cause });
  }
  if (prepared.entry.kind !== "workflow")
    throw new LoomError("load", "Expected a Workflow entry");
  const root = prepared.entry.value;
  const collected = new Map<string, JsonValue[]>(
    Object.entries(binding.collected ?? {}),
  );
  let progress = binding.workflow;
  if (!progress) {
    const parsed = await observeBoundary(peer, "entry.input.schema", () =>
      parseBoundary(root.inputSchema, binding.input, "input"),
    );
    progress = workflowProgressSchema.parse(
      await peer.request(
        "workflow.input",
        await validateBoundaryData(peer, parsed, "input"),
      ),
    );
  }
  while (progress.next !== null) {
    signal.throwIfAborted();
    const { stepPath: path, next: name } = progress;
    if (!path) throw new Error("Missing Workflow path");
    if (progress.current !== name) await peer.request("step.start", { name });
    const { workflow, depth, nodes, node, index, view, before } = position(
      root,
      progress,
      path,
    );
    let value: JsonValue;
    let target: string | undefined;
    let finished: Extract<WorkflowCommit, { kind: "value" }>["finished"];
    if (!("component" in node) && node.kind !== "map") {
      const change = await advanceLoop(
        node,
        path,
        before,
        progress,
        collected,
        peer,
      );
      if (change.kind === "iterate") {
        progress = await commit(progress, change);
        continue;
      }
      if (change.exhausted) {
        await commit(progress, {
          kind: "value",
          value: change.value,
          finished: change.finished,
          exhausted: true,
          nextPath: null,
        });
        throw new LoomError(
          "execution",
          `Loop '${name}' reached its limit of ${change.finished.max} iterations`,
        );
      }
      ({ value, target, finished } = change);
    } else if (!("component" in node)) {
      const { transform } = node;
      value = await observeBoundary(peer, "step.map", () => {
        const result = transform(before as never, view as never);
        validateData(result, "output");
        return result;
      });
    } else {
      const { component } = node;
      let raw: unknown;
      if (progress.completedExecution && binding.completedStep) {
        raw = binding.completedStep.value;
      } else if (component.kind === "ask") {
        if (binding.workflow?.next === name && binding.stepAnswer)
          raw = binding.stepAnswer;
        else {
          const factory = component.request;
          const request =
            typeof factory === "function"
              ? askInputSchema.parse(await factory(view as never))
              : factory;
          const checked = askRequestSchema.parse(request);
          createAnswerSchema(checked);
          const definition = checked.schema instanceof z.ZodType;
          await peer.request("workflow.ask", {
            name,
            question: definition ? describeQuestion(checked) : checked,
            ...(definition && { validation: "definition" }),
          });
          return;
        }
      } else if (
        component.kind === "workflow" &&
        progress.returned !== undefined
      ) {
        const returned = progress.returned;
        const schema = node.output?.schema;
        raw = schema
          ? await observeBoundary(peer, "component.output.schema", () =>
              parseBoundary(schema, returned, "output"),
            )
          : returned;
      } else {
        let parsed = progress.stepInput;
        if (parsed === undefined) {
          const supplied = node.input?.transform
            ? await transform("input", node.input.transform, before, view, name)
            : before;
          const schema =
            node.input?.schema ??
            (component.kind === "code" ? component.inputSchema : undefined);
          const input = schema
            ? await observeBoundary(peer, "step.input.schema", () =>
                parseBoundary(schema, supplied, "input"),
              )
            : supplied;
          parsed = await validateBoundaryData(peer, input, "input");
        }
        signal.throwIfAborted();
        if (component.kind === "workflow") {
          const input = await observeBoundary(
            peer,
            "workflow.input.schema",
            () => parseBoundary(component.inputSchema, parsed, "input"),
          );
          const first = component.steps[0];
          if (!first) throw new Error("Empty child Workflow");
          validateData(input, "input");
          progress = await commit(progress, {
            kind: "call",
            input,
            nextPath: [...path, stepSegment(first)],
          });
          continue;
        }
        let completion: InvocationResult;
        let executionId: string;
        if (component.kind === "code") {
          const ready = beginResultSchema.parse(
            await peer.request("begin", {
              kind: component.kind,
              input: parsed,
              runtime: getRuntimeInfo(),
            }),
          );
          executionId = ready.executionId;
          const context = executionContext(
            peer,
            binding,
            executionId,
            signal,
            freezeView(path),
          );
          worker.bindContext(context);
          completion = await execCode(
            component,
            ready.input,
            context,
            ready.metadata,
            signal,
            peer,
            node,
          );
        } else {
          const key = formatStepPath(path, "static");
          const tools = binding.tools?.steps;
          ({ executionId, completion } = await execAgent(
            component,
            parsed,
            binding,
            peer,
            signal,
            worker,
            {
              stepPath: freezeView(path),
              tools:
                tools && Object.hasOwn(tools, key) ? tools[key] : undefined,
              outputSchema: node.output?.schema,
            },
          ));
        }
        signal.throwIfAborted();
        await peer.request("execution.complete", { executionId, completion });
        worker.bindContext(undefined);
        if (completion.result.status !== "succeeded")
          throw fromErrorData(completion.result.error);
        raw = completion.value;
      }
      validateData(raw, "output");
      const output = node.output?.transform
        ? await transform("output", node.output.transform, raw, view, name)
        : raw;
      value = await observeBoundary(peer, "step.output.validate", () => {
        validateData(output, "output");
        return output;
      });
      if (node.route)
        target = await observeBoundary(peer, "step.route", () =>
          routeTo(node.route, value, view),
        );
    }
    const control =
      target === "[BREAK]" || target === "[CONTINUE]" ? target : undefined;
    const next = target
      ? nodes.find((other) => other.name === target)
      : nodes[index + 1];
    let nextPath: StepPath | null;
    if (next) nextPath = [...path.slice(0, -1), stepSegment(next)];
    else if (target !== "[END_WORKFLOW]" && path.length > depth + 1) {
      const loop = path.at(-2);
      if (loop?.kind !== "loop") throw new Error("Missing enclosing loop");
      nextPath = [...path.slice(0, -2), { kind: "loop", name: loop.name }];
    } else {
      const checked = await observeBoundary(
        peer,
        "workflow.output.schema",
        () => parseBoundary(workflow.outputSchema, value, "output"),
      );
      validateData(checked, "output");
      value = checked;
      nextPath = depth ? path.slice(0, depth) : null;
    }
    progress = await commit(progress, {
      kind: "value",
      value,
      nextPath,
      ...(control && { control }),
      ...(finished && { finished }),
    });
  }
  return { result: { status: "succeeded" } };

  async function commit(current: WorkflowProgress, change: WorkflowCommit) {
    signal.throwIfAborted();
    await peer.request("step.commit", { name: current.next, commit: change });
    return advanceWorkflow(current, change);
  }

  function transform(
    side: "input" | "output",
    fn: (...args: never[]) => unknown,
    source: JsonValue,
    view: View,
    name: string,
  ) {
    const stage = `step.${side}.transform` as const;
    return observeBoundary(peer, stage, async () => {
      try {
        return await fn(freezeView(source) as never, view as never);
      } catch (cause) {
        throw new LoomError(
          "execution",
          `Step '${name}' ${side}.transform failed`,
          { cause, details: { step: name, stage } },
        );
      }
    });
  }
}
