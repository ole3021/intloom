import { LoomError } from "../errors.ts";

const messages = {
  discovery:
    "The Kernel database is busy during service discovery. Try again shortly.",
  startup: "The Kernel database is busy during service startup.",
  operation: "The Kernel database is busy while processing the request.",
  store: "The Loom storage database is busy.",
};

export function isSqliteBusy(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "ERR_SQLITE_ERROR" &&
    "errcode" in error &&
    error.errcode === 5
  );
}

export function busyError(
  stage: keyof typeof messages,
  started: number,
  attempts = 1,
) {
  const elapsed = Math.round(performance.now() - started);
  return new LoomError(
    stage === "discovery" ? "execution" : "internal",
    messages[stage],
    {
      details: {
        stage,
        sqliteCode: "SQLITE_BUSY",
        attempts,
        ...(stage === "discovery"
          ? { waitedMs: elapsed }
          : { elapsedMs: elapsed }),
      },
    },
  );
}
