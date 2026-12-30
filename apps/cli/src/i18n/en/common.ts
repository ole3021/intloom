export const common = {
  status: "Status:",
  defaultOperation: "Default",
  delivered: "Delivered",
  noDelivery: "No file delivery recorded",
  incompatible: (name: string, version: string) =>
    `${name}@${version} is incompatible. Its package.json has no loom field.`,
  cause: "Cause:",
  node: "Intloom CLI requires Node.js 26.4.0 or later.",
  terminal: (name: string) =>
    `Use an interactive terminal or run ` +
    name +
    " run --help for scripted usage.",
  launch: (name: string) =>
    `Cannot open the terminal workspace. Check native dependencies and Node FFI support. Use ` +
    name +
    " --help for commands.",
  target: "Expected one Run ID, built directory, installed package or project.",
  projectRequired:
    "A project-only Loom requires a project selection. Enable the build with intloom project add and select the package by name with --project DIR.",
  projectEffort:
    "A static preview cannot check reasoning effort. Enable the build and use intloom loom info NAME --project DIR --entry ID with --effort or --step-effort.",
  stopped: "The Kernel is stopped. Start it in the service panel.",
  discoveryBusy:
    "The Kernel database is busy during service discovery. Try again shortly.",
  startupBusy: "The Kernel database is busy during service startup.",
  operationBusy: "The Kernel database is busy while processing the request.",
  storeBusy: "The Loom storage database is busy.",
  changed:
    "The Kernel instance changed. Check active Runs before trying again.",
  missing: (id: string) => `Run not found · ${id}`,
  unknown:
    "The submission receipt was lost. Check Runs before submitting again.",
  file: (state: string) => `Cannot open this recorded file · ${state}`,
  restart: "The previous Kernel stopped, but a new instance could not start.",
  stopUnknown: "The stop was not confirmed. Kernel status is unavailable.",
  stopLost:
    "The stop receipt was lost. The Kernel is stopped. Check individual Runs.",
  stopReplaced: "The stop receipt was lost. Another Kernel is now running.",
  stopActive:
    "The stop was not confirmed. The original Kernel is still running.",
  disconnected: "Disconnected. Reconnecting to the same data directory…",
  pending: "Waiting for an answer",
  paused: "Workflow paused",
  migrationBlocked:
    "Finish or cancel open Runs. Resume failed Workflows or explicitly give up continuation before migrating the shared storage.",
  migrationFailed:
    "Shared storage migration failed. The previous data and default version are unchanged.",
  migrationRequired:
    "Shared storage migration required. Use loom use NAME@VERSION for a managed package or loom migrate TARGET for a local build or project-only Loom.",
  migrating:
    "Shared storage migration in progress. Try again when it finishes.",
  storeIncompatible:
    "This version cannot use the current shared storage. Select a version that includes all applied migrations.",
  interrupted: "Run interrupted",
};
