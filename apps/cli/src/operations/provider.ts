import type { ProviderInstance } from "@intloom/kernel/protocol";

// The two clients preserve per-model edits when switching between a catalog
// and an explicit list. A manual connection has no catalog to annotate.
export function selectProviderModels(
  config: ProviderInstance,
  selection: ReadonlySet<string> | readonly string[] | "follow" | "manual",
): ProviderInstance {
  const { models, modelHints, ...connection } = config;
  const edits = models ?? modelHints ?? {};
  if (selection === "manual") return connection;
  if (selection === "follow") {
    const hints = Object.fromEntries(
      Object.entries(edits).filter(([, fields]) => Object.keys(fields).length),
    );
    return {
      ...connection,
      ...(Object.keys(hints).length && { modelHints: hints }),
    };
  }
  return {
    ...connection,
    models: Object.fromEntries(
      Array.from(selection, (id) => [id, edits[id] ?? {}]),
    ),
  };
}
