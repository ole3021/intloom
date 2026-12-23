import { locale } from "./resolve.ts";
import { commandLine } from "../operations/quote.ts";
import { common as english } from "./en/common.ts";

export const common =
  locale === "zh-CN" ? (await import("./zh-CN/common.ts")).common : english;

export function projectIssue(details: unknown) {
  if (!details || typeof details !== "object" || !("reason" in details)) return;
  if (details.reason === "project-required") return common.projectRequired;
  if (details.reason === "project-effort-required") return common.projectEffort;
}

export function storeIssue(details: unknown) {
  if (!details || typeof details !== "object" || !("reason" in details)) return;
  switch (details.reason) {
    case "migration-blocked":
      return common.migrationBlocked;
    case "migration-failed":
      return `${common.migrationFailed}${"version" in details ? `  ${details.version}` : ""}`;
    case "migration-required":
      return common.migrationRequired;
    case "migration-in-progress":
      return common.migrating;
    case "incompatible":
      return common.storeIncompatible;
  }
}

export function loomUpgradeHint(details: unknown, dataDir?: string) {
  if (
    details &&
    typeof details === "object" &&
    "reason" in details &&
    details.reason === "incompatible-loom" &&
    "name" in details &&
    typeof details.name === "string" &&
    "version" in details &&
    typeof details.version === "string"
  )
    return {
      message: common.incompatible(details.name, details.version),
      command: commandLine(dataDir, "loom", "upgrade", details.name),
    };
}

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

export function describeError(error: unknown, dataDir?: string): string {
  if (!(error instanceof Error)) return String(error);
  if ("details" in error) {
    const project = projectIssue(error.details);
    if (project) return project;
    const busy = busyMessage(error.details);
    if (busy) return busy;
    const store = storeIssue(error.details);
    if (store) return store;
    const upgrade = loomUpgradeHint(error.details, dataDir);
    if (upgrade) return `${upgrade.message}\n${upgrade.command}`;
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
