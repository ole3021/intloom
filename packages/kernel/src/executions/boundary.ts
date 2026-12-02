import { LoomError, toErrorData } from "../errors.ts";
import type { BoundaryFact } from "../runs/contracts.ts";
import type { Peer } from "./process/protocol.ts";

export async function observeBoundary<T>(
  peer: Peer,
  boundary: BoundaryFact["boundary"],
  perform: () => T | Promise<T>,
): Promise<T> {
  await peer.request("history.boundary", {
    boundary,
    outcome: { status: "started" },
  });
  let value: T;
  try {
    value = await perform();
  } catch (cause) {
    const error =
      cause instanceof LoomError
        ? cause
        : new LoomError("execution", `${boundary} failed`, { cause });
    await peer.request("history.boundary", {
      boundary,
      outcome: { status: "failed", error: toErrorData(error) },
    });
    throw cause;
  }
  await peer.request("history.boundary", {
    boundary,
    outcome: { status: "succeeded" },
  });
  return value;
}
