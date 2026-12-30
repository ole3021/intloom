import type { LoomEntryPreview } from "@intloom/kernel";
import { common } from "../i18n/common.ts";
import type { Loaded } from "./workspace.ts";

export type SelectedLoom = Loaded &
  Pick<LoomEntryPreview, "entryKind" | "input">;

export function hasEntry(loaded: Loaded): loaded is SelectedLoom {
  return !!loaded.input && !!loaded.entryKind;
}

export function entryLabel(
  { entryId, name }: Pick<LoomEntryPreview, "entryId" | "name">,
  defaultEntry?: string,
) {
  const label = name && name !== entryId ? `${name} (${entryId})` : entryId;
  return entryId === defaultEntry
    ? `${label}  [${common.defaultOperation}]`
    : label;
}

export function loomTitle(loaded: Loaded) {
  const entry = loaded.entries?.find((item) => item.entryId === loaded.entryId);
  return entry ? `${loaded.name} · ${entryLabel(entry)}` : loaded.name;
}
