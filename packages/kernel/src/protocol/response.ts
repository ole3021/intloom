import type { RunOutcome } from "./outcome.ts";

export type RunOutcomeRead =
  | { readonly status: "not-found" }
  | { readonly status: "not-ready" }
  | { readonly status: "ready"; readonly outcome: RunOutcome };

export type RunFileLocation =
  | { readonly status: "available"; readonly path: string }
  | {
      readonly status:
        | "not-found"
        | "not-recorded"
        | "outside-work-dir"
        | "unavailable";
    };
