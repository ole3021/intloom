import type {
  ProviderInfo,
  RecordedModelPurpose,
  SettingsScope,
} from "@intloom/kernel/protocol";
import { t } from "../ui/messages.ts";
import type { SettingsData } from "./data.ts";

export function references(data: SettingsData | undefined, info: ProviderInfo) {
  const refs: {
    id: string;
    source: SettingsScope["scope"];
    purpose: string;
    inherited: boolean;
  }[] = [];
  if (!data?.scope) return refs;
  const local = data.scope.scope;
  for (const source of local === "global"
    ? (["global"] as const)
    : (["global", local] as const)) {
    const saved = source === "global" ? data.global : data.saved;
    for (const [key, ref] of Object.entries(saved)) {
      if (
        !ref ||
        typeof ref === "string" ||
        !("model" in ref) ||
        ref.type !== info.type ||
        ref.instance !== info.instance
      )
        continue;
      const purpose = key as RecordedModelPurpose;
      refs.push({
        id: ref.model,
        source,
        purpose:
          purpose === "default" ||
          purpose === "reasoning" ||
          purpose === "coding"
            ? t.purposes[purpose]
            : purpose,
        inherited:
          source === "global" &&
          local !== "global" &&
          data.effective[purpose]?.source === "global" &&
          (!data.loaded || data.required.has(purpose)),
      });
    }
  }
  return refs;
}

export function referenceSummary(refs: ReturnType<typeof references>) {
  return refs
    .map((r) => `${t.applyModels.targets[r.source]} · ${r.purpose}`)
    .join(t.applyModels.separator);
}

export function impact(
  data: SettingsData | undefined,
  refs: ReturnType<typeof references>,
) {
  const m = t.providerManagement;
  const scope = data?.scope?.scope;
  const areas = [t.applyModels.targets.global];
  if (scope && scope !== "global") areas.push(t.applyModels.targets[scope]);
  const inherited = refs.filter((r) => r.inherited);
  return [
    `${m.direct} · ${refs.length || m.none}`,
    ...refs.map(
      ({ source, purpose, id }) =>
        `  ${t.applyModels.targets[source]} · ${purpose} · ${id}`,
    ),
    inherited.length &&
      `${m.inherited} · ${data?.loaded?.name ?? areas.at(-1)} · ${inherited.map((r) => r.purpose).join(t.applyModels.separator)}`,
    m.checked(areas.join(t.applyModels.separator)),
  ]
    .filter(Boolean)
    .join("\n");
}
