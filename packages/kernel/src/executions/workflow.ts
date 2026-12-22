import {
  askInputSchema,
  askRequestSchema,
  describeQuestion,
  createAnswerSchema,
  type AskInput,
  workflowStepResultSchema,
  type JsonValue,
  type WorkflowStepResult,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { fromErrorData, LoomError } from "../errors.ts";
import { workflowProgressSchema } from "../runs/contracts.ts";
import { advanceWorkflow } from "../runs/projection.ts";
import { advanceLoop, business, freezeView, iteration } from "./loop.ts";
import { execAgent, type WorkerBindings } from "./agent/call.ts";
import {
  execCode,
  parseBoundary,
  prepareCall,
  transformEntryInput,
  validateData,
  validateBoundaryData,
} from "./call.ts";
import { executionContext } from "./context.ts";
import { observeBoundary } from "./boundary.ts";
import type { CompleteExe, ExecResult } from "./contracts.ts";
import { getRuntimeInfo } from "./runtime-info.ts";
import {
  beginResultSchema,
  type Peer,
  type RunProcessBinding,
} from "./process/protocol.ts";

export async function callWorkflow(
  binding: RunProcessBinding,
  peer: Peer,
  signal: AbortSignal,
  worker: WorkerBindings,
): Promise<CompleteExe | undefined> {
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
  const { steps: nodes, loop } = prepared.entry.value;
  const collected = binding.collected ?? [];
  const at = (i: number) =>
    loop?.start === i ? loop.name : (nodes[i]?.name ?? null);
  let progress = binding.workflow;
  if (!progress) {
    const input = await observeBoundary(peer, "entry.input.schema", () =>
      parseBoundary(prepared.inputSchema, binding.input, "input"),
    );
    const validated = await peer.request<JsonValue>(
      "workflow.input",
      await validateBoundaryData(peer, input, "input"),
    );
    const firstInput = binding.fromEntryInput
      ? await transformEntryInput(binding.fromEntryInput, validated, peer)
      : undefined;
    signal.throwIfAborted();
    progress = workflowProgressSchema.parse(
      await peer.request("workflow.prepare", {
        first: at(0),
        ...(firstInput === undefined ? {} : { firstInput }),
      }),
    );
  }
  while (progress.next !== null) {
    signal.throwIfAborted();
    const name: string = progress.next;
    if (progress.current !== name) await peer.request("step.start", { name });
    if (loop && name === loop.name) {
      const change = await advanceLoop(loop, nodes, progress, collected, peer);
      signal.throwIfAborted();
      await peer.request("step.commit", { name, ...change });
      if (change.loop.exhausted)
        throw new LoomError(
          "execution",
          `Loop '${name}' reached its limit of ${loop.kind === "repeat" ? loop.max : 0} iterations`,
        );
      progress = advanceWorkflow(progress, name, change.next, {
        loop: change.loop,
        ...(change.result && { stepValue: change.result }),
      });
      continue;
    }
    const index = nodes.findIndex((node) => node.name === name);
    const node = nodes[index];
    if (!node)
      throw new LoomError(
        "load",
        `Workflow Step '${name}' is not in this build`,
      );
    const round = iteration(progress);
    const view = freezeView({
      loop: round,
      name,
      input: progress.input,
      steps: progress.steps,
      ...(progress.previous === undefined
        ? {}
        : { previous: { name: progress.previous } }),
    });
    let value: JsonValue | undefined;
    if (progress.completedExe && binding.completedStep) {
      value = binding.completedStep.value;
    } else if (node.ask) {
      if (
        binding.workflow?.next === name &&
        binding.workflow.loop?.index === round?.index &&
        binding.stepAnswer
      ) {
        value = binding.stepAnswer;
      } else {
        const request =
          typeof node.ask === "function"
            ? askInputSchema.parse(
                await (
                  node.ask as (
                    step: typeof view,
                  ) => AskInput | Promise<AskInput>
                )(view),
              )
            : node.ask;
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
    } else {
      const before =
        view.previous === undefined
          ? round
            ? round.input
            : progress.firstInput === undefined
              ? view.input
              : freezeView(progress.firstInput)
          : node.simple
            ? business(view.steps[view.previous.name])
            : view.steps[view.previous.name];
      const transform = node.input?.transform as
        | ((value: unknown, step: typeof view) => unknown)
        | undefined;
      const supplied =
        progress.stepInput !== undefined
          ? progress.stepInput
          : transform
            ? await observeBoundary(peer, "step.input.transform", async () => {
                try {
                  return await transform(before, view);
                } catch (cause) {
                  throw new LoomError(
                    "execution",
                    `Step '${name}' input.transform failed`,
                    {
                      cause,
                      details: { step: name, stage: "step.input.transform" },
                    },
                  );
                }
              })
            : before;
      const definition = node.exec;
      const inputSchema =
        node.input?.schema ??
        (definition.kind === "code" ? definition.inputSchema : undefined);
      const parsed =
        inputSchema && progress.stepInput === undefined
          ? await observeBoundary(peer, "step.input.schema", () =>
              parseBoundary(inputSchema, supplied, "input"),
            )
          : supplied;
      await validateBoundaryData(peer, parsed, "input");
      signal.throwIfAborted();
      let completion: ExecResult;
      let exeId: string;
      if (definition.kind === "code") {
        const ready = beginResultSchema.parse(
          await peer.request("begin", {
            kind: "code",
            input: parsed,
            runtime: getRuntimeInfo(),
          }),
        );
        exeId = ready.exeId;
        const context = executionContext(peer, binding, exeId, signal, name);
        worker.bindContext(context);
        completion = await execCode(
          definition,
          ready.input,
          context,
          ready.metadata,
          signal,
          peer,
          node.output?.schema ?? definition.outputSchema,
        );
      } else {
        const stepTools = binding.tools?.steps;
        ({ exeId, completion } = await execAgent(
          definition,
          parsed,
          binding,
          peer,
          signal,
          worker,
          {
            stepName: name,
            tools:
              stepTools && Object.hasOwn(stepTools, name)
                ? stepTools[name]
                : undefined,
            outputSchema: node.output?.schema,
          },
        ));
      }
      signal.throwIfAborted();
      await peer.request("exe.complete", {
        exeId,
        completion,
      });
      worker.bindContext(undefined);
      if (completion.result.status !== "succeeded")
        throw fromErrorData(completion.result.error);
      value = completion.value;
    }
    const adapt = node.output?.transform as
      | ((value: unknown, step: typeof view) => unknown)
      | undefined;
    const raw = adapt
      ? await observeBoundary(peer, "step.output.transform", async () => {
          try {
            return await adapt(value, view);
          } catch (cause) {
            throw new LoomError(
              "execution",
              `Step '${name}' output.transform failed`,
              {
                cause,
                details: { step: name, stage: "step.output.transform" },
              },
            );
          }
        })
      : value === undefined
        ? {}
        : { data: value };
    const result: WorkflowStepResult =
      await observeBoundary<WorkflowStepResult>(
        peer,
        "step.output.validate",
        () => {
          const checked = workflowStepResultSchema.safeParse(
            raw === undefined ? {} : raw,
          );
          if (!checked.success)
            throw new LoomError(
              "validation",
              `Step '${name}' did not return a Workflow result`,
              { details: { stage: "step-output" } },
            );
          validateData(checked.data, "output");
          return checked.data;
        },
      );
    const destination: string | null = await observeBoundary(
      peer,
      "step.route",
      () => {
        const route = result.next;
        if (route === undefined)
          return loop && round && index + 1 === loop.start + loop.size
            ? loop.name
            : at(index + 1);
        if (route === "[END_WORKFLOW]") return null;
        if (round && (route === "[BREAK]" || route === "[CONTINUE]"))
          return route;
        if (node.next && Object.hasOwn(node.next, route)) {
          const destination = node.next[route];
          return destination === "[END_WORKFLOW]"
            ? null
            : (destination ?? null);
        }
        throw new LoomError(
          "validation",
          `Unknown next route '${route}' in Step '${name}'`,
        );
      },
    );
    signal.throwIfAborted();
    const control =
      loop && (destination === "[CONTINUE]" || destination === "[BREAK]");
    const next = control ? loop.name : destination;
    const stepValue = control ? { ...result, next: destination } : result;
    await peer.request("step.commit", { name, next, result: stepValue });
    progress = advanceWorkflow(progress, name, next, { stepValue });
  }
  return { result: { status: "succeeded" } };
}
