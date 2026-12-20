export const common = {
  status: "Status:",
  delivered: "Delivered",
  noDelivery: "No file delivery recorded",
  incompatible: (name: string, version: string) =>
    `${name}@${version} is incompatible. Its package.json has no loom field.`,
  cause: "Cause:",
  node: "IntLoom CLI requires Node.js 26.4.0 or later.",
  terminal: (name: string) =>
    `Use an interactive terminal or run ` +
    name +
    " run --help for scripted usage.",
  launch: (name: string) =>
    `Cannot open the terminal workspace. Check native dependencies and Node FFI support. Use ` +
    name +
    " --help for commands.",
  target: "Expected one Run ID, built directory, installed package or project.",
  installed: "Select an installed Loom by name without a version.",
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
  interrupted: "Run interrupted",
};
