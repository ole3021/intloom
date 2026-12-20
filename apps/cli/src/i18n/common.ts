import { locale } from "./resolve.ts";
import { common as english } from "./en/common.ts";

export const common =
  locale === "zh-CN" ? (await import("./zh-CN/common.ts")).common : english;

export function busyMessage(details: unknown) {
  if (
    !details ||
    typeof details !== "object" ||
    !("sqliteCode" in details) ||
    details.sqliteCode !== "SQLITE_BUSY" ||
    !("stage" in details)
  )
    return;
  switch (details.stage) {
    case "discovery":
      return common.discoveryBusy;
    case "startup":
      return common.startupBusy;
    case "operation":
      return common.operationBusy;
    case "store":
      return common.storeBusy;
  }
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if ("details" in error) {
    const busy = busyMessage(error.details);
    if (busy) return busy;
  }
  return "localizedMessage" in error
    ? String(error.localizedMessage)
    : error.message;
}

export class ServiceError extends Error {
  readonly localizedMessage: string;
  constructor(
    key:
      | "stopUnknown"
      | "stopLost"
      | "stopReplaced"
      | "stopActive"
      | "changed"
      | "stopped"
      | "unknown"
      | "restart",
    cause?: unknown,
  ) {
    super(english[key] + (cause instanceof Error ? ` ${cause.message}` : ""));
    this.localizedMessage =
      common[key] + (cause instanceof Error ? ` ${describeError(cause)}` : "");
  }
}
