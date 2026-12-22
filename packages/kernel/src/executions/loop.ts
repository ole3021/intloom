import {
  formatStepPath,
  stepSegment,
  type JsonValue,
  type StepPath,
  type WorkflowLoop,
} from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";
import type {
  LoopPosition,
  WorkflowCommit,
  WorkflowProgress,
} from "../runs/contracts.ts";
import { observeBoundary } from "./boundary.ts";
import { validateData } from "./call.ts";
import type { Peer } from "./process/protocol.ts";

export function freezeView<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const nested of Object.values(value)) freezeView(nested);
    Object.freeze(value);
  }
  return value;
}

type Iteration = Extract<WorkflowCommit, { kind: "iterate" }>;
type Finish = {
  kind: "value";
  value: JsonValue;
  finished: LoopPosition;
  target?: string;
  exhausted?: true;
};

export async function advanceLoop(
  loop: WorkflowLoop,
  path: StepPath,
  input: JsonValue,
  progress: WorkflowProgress,
  collected: Map<string, JsonValue[]>,
  peer: Peer,
): Promise<Iteration | Finish> {
  const first = loop.steps[0];
  if (!first) throw new Error("Missing loop body");
  const start = stepSegment(first);
  function iterate(
    position: LoopPosition,
    aggregate?: JsonValue,
    item?: JsonValue,
  ): Iteration {
    return {
      kind: "iterate",
      position,
      nextPath: [
        ...path.slice(0, -1),
        { kind: "loop", name: loop.name, index: position.index },
        start,
      ],
      ...(aggregate !== undefined && { aggregate }),
      ...(item !== undefined && { item }),
    };
  }

  const frame = progress.stack[path.length - 1];
  if (!frame) {
    const initial = {
      name: loop.name,
      ...(loop.label && { label: loop.label }),
      index: 0,
      completed: 0,
    };
    if (loop.kind === "repeat") return iterate({ ...initial, max: loop.max });
    if (!Array.isArray(input))
      throw new LoomError(
        "validation",
        `Loop '${formatStepPath(path)}' requires an array`,
      );
    const position = { ...initial, total: input.length };
    if (!input.length)
      return {
        kind: "value",
        value: loop.initial === undefined ? [] : loop.initial,
        finished: { ...position, finished: true },
      };
    return iterate(position, loop.initial);
  }
  if (frame.kind !== "loop" || !frame.previous)
    throw new Error("Missing loop body result");
  const state = frame.steps[frame.previous];
  if (state === undefined) throw new Error("Missing committed loop value");
  const { position } = frame;
  const completed = position.completed + 1;
  const finished = { ...position, completed, finished: true as const };
  const next = { ...position, index: completed, completed };
  const stop = progress.control === "[BREAK]";
  if (loop.kind === "repeat") {
    const { until } = loop;
    if (
      stop ||
      (await observeBoundary(peer, "loop.until", () => {
        const done = until(freezeView(state) as never);
        if (typeof done !== "boolean")
          throw new LoomError(
            "validation",
            "until must return a boolean synchronously",
          );
        return done;
      }))
    )
      return { kind: "value", value: state, finished };
    if (completed >= loop.max)
      return {
        kind: "value",
        value: state,
        finished,
        ...(loop.onLimit ? { target: loop.onLimit } : { exhausted: true }),
      };
    return iterate(next, state);
  }

  const { map, reduce } = loop;
  let aggregate = frame.aggregate;
  let item: JsonValue | undefined;
  if (progress.control !== "[CONTINUE]") {
    const value = freezeView(state);
    const mapped = map
      ? await observeBoundary(peer, "loop.map", () => {
          const output = map(value as never);
          validateData(output, "output");
          return freezeView(output);
        })
      : value;
    if (reduce)
      aggregate = await observeBoundary(peer, "loop.reduce", () => {
        const output = reduce(freezeView(aggregate) as never, mapped as never);
        validateData(output, "output");
        return output;
      });
    else item = mapped;
  }
  const key = formatStepPath(path);
  if (item !== undefined) {
    const list = collected.get(key) ?? [];
    list.push(item);
    collected.set(key, list);
  }
  if (!stop && completed !== position.total)
    return iterate(next, aggregate, item);
  const value =
    aggregate === undefined ? (collected.get(key) ?? []) : aggregate;
  collected.delete(key);
  return { kind: "value", value, finished };
}
