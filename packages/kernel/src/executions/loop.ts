import type {
  JsonValue,
  WorkflowDefinition,
  WorkflowStepResult,
} from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";
import {
  loopPosition,
  type LoopCommit,
  type WorkflowProgress,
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

export function business(result: WorkflowStepResult | undefined): JsonValue {
  if (!result) throw new Error("Missing previous Step result");
  if (result.error !== undefined)
    throw new LoomError(
      "validation",
      "Handle the Step error with an explicit input transform or route",
    );
  return result.data ?? null;
}

function source(progress: WorkflowProgress, previous?: string) {
  if (previous) return business(progress.steps[previous]);
  return progress.firstInput === undefined
    ? progress.input
    : progress.firstInput;
}

export function iteration(progress: WorkflowProgress) {
  const position = progress.loop;
  if (!position) return;
  const { index, total, max, aggregate } = position;
  if (total !== undefined)
    return {
      index,
      total,
      input: (source(progress, position.source) as JsonValue[])[index],
    };
  return {
    index,
    max,
    input: index === 0 ? source(progress, position.source) : aggregate,
  };
}

type Transition = {
  next: string | null;
  result?: WorkflowStepResult;
  loop: LoopCommit;
};

// A group is scheduled once on entry and once after each committed body.
export async function advanceLoop(
  loop: NonNullable<WorkflowDefinition["loop"]>,
  steps: WorkflowDefinition["steps"],
  progress: WorkflowProgress,
  collected: JsonValue[],
  peer: Peer,
): Promise<Transition> {
  const first = steps[loop.start]?.name;
  if (!first) throw new Error("Missing loop body");
  const after = steps[loop.start + loop.size]?.name ?? null;
  const position = progress.loop;
  if (!position) {
    const input = source(progress, progress.previous);
    if (loop.kind === "forEach" && !Array.isArray(input))
      throw new LoomError(
        "validation",
        `Loop '${loop.name}' requires an array`,
      );
    if (loop.kind === "forEach" && Array.isArray(input) && !input.length)
      return {
        next: after,
        result: { data: loop.initial === undefined ? [] : loop.initial },
        loop: {
          finished: {
            name: loop.name,
            ...(loop.label && { label: loop.label }),
            finished: true,
            index: 0,
            completed: 0,
            total: 0,
          },
        },
      };
    return {
      next: first,
      loop: {
        position: {
          name: loop.name,
          ...(loop.label && { label: loop.label }),
          index: 0,
          completed: 0,
          ...(progress.previous && { source: progress.previous }),
          members: steps
            .slice(loop.start, loop.start + loop.size)
            .map((node) => node.name),
          ...(loop.kind === "repeat"
            ? { max: loop.max }
            : {
                total: (input as JsonValue[]).length,
                ...(loop.initial !== undefined && { aggregate: loop.initial }),
              }),
        },
      },
    };
  }
  const result = progress.previous && progress.steps[progress.previous];
  if (!result) throw new Error("Missing loop body result");
  const stop = result.next === "[BREAK]";
  const completed = position.completed + 1;
  const finished = {
    ...loopPosition(position),
    completed,
    finished: true as const,
  };
  if (result.error !== undefined)
    return { next: null, result, loop: { finished } };
  const nextPosition = { ...position, index: completed, completed };
  if (loop.kind === "repeat") {
    const state = result.data;
    if (state === undefined)
      throw new LoomError("validation", `Loop '${loop.name}' requires a state`);
    if (
      stop ||
      (await observeBoundary(peer, "loop.until", () => {
        const done = loop.until(freezeView(state) as never);
        if (typeof done !== "boolean")
          throw new LoomError(
            "validation",
            "until must return a boolean synchronously",
          );
        return done;
      }))
    )
      return { next: after, result: { data: state }, loop: { finished } };
    if (completed >= loop.max)
      return {
        next: loop.onLimit ?? null,
        result: { data: state },
        loop: loop.onLimit ? { finished } : { finished, exhausted: true },
      };
    return {
      next: first,
      loop: { position: { ...nextPosition, aggregate: state } },
    };
  }
  const { map, reduce } = loop;
  let aggregate = position.aggregate;
  let item: JsonValue | undefined;
  if (result.data !== undefined) {
    const value = freezeView(result.data);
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
    else {
      item = mapped;
      collected.push(mapped);
    }
  }
  const appended = item === undefined ? {} : { item };
  if (stop || completed === position.total)
    return {
      next: after,
      result: { data: aggregate === undefined ? collected : aggregate },
      loop: { ...appended, finished },
    };
  return {
    next: first,
    loop: {
      ...appended,
      position: {
        ...nextPosition,
        ...(aggregate !== undefined && { aggregate }),
      },
    },
  };
}
