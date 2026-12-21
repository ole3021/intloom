import type { LoomEntryPreview } from "@intloom/kernel";
import type { Loaded } from "./workspace.ts";

export type SelectedLoom = Loaded &
  Pick<LoomEntryPreview, "entryKind" | "input">;

export function hasEntry(loaded: Loaded): loaded is SelectedLoom {
  return !!loaded.input && !!loaded.entryKind;
}

export function entryLabel({ entryId, name }: LoomEntryPreview) {
  return name && name !== entryId ? `${name} (${entryId})` : entryId;
}

export function loomTitle(loaded: Loaded) {
  const entry = loaded.entries?.find((item) => item.entryId === loaded.entryId);
  return entry ? `${loaded.name} · ${entryLabel(entry)}` : loaded.name;
}
