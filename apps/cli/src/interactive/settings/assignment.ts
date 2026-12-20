import { isDeepStrictEqual } from "node:util";
import type {
  EffectiveModels,
  ModelPurpose,
  ModelRef,
  SettingsScope,
} from "@intloom/kernel/protocol";
import type { WorkspaceApi } from "../../operations/workspace.ts";

export function assignments(
  purposes: readonly ModelPurpose[],
  effective: EffectiveModels,
  scope: SettingsScope,
  model: ModelRef,
  requested?: ModelPurpose,
) {
  return purposes.map((purpose) => {
    const current = effective[purpose];
    const blocked =
      !!current &&
      current.source !== "global" &&
      current.source !== scope.scope;
    const prev = current?.model;
    const same =
      !!prev &&
      "model" in prev &&
      prev.type === model.type &&
      prev.instance === model.instance &&
      prev.model === model.model;
    const checked =
      !same &&
      !blocked &&
      (requested
        ? requested === purpose
        : !current && (scope.scope !== "global" || purpose === "default"));
    return { purpose, current, blocked, same, checked };
  });
}

export async function applyModel(
  api: Pick<WorkspaceApi, "getSettings" | "effectiveSettings" | "setSettings">,
  origin: SettingsScope,
  target: SettingsScope,
  preview: EffectiveModels,
  selected: readonly ModelPurpose[],
  model: ModelRef,
  context?: { scope: SettingsScope; effective: EffectiveModels },
) {
  // Check the original context even when writing globally. A new local
  // override would hide the global choice from the Loom that led us here.
  const [saved, effective, local] = await Promise.all([
    api.getSettings(target),
    api.effectiveSettings(origin),
    context && api.effectiveSettings(context.scope),
  ]);
  const changed = selected.some((purpose) => {
    const before = preview[purpose];
    const now = effective[purpose];
    return (
      !sameSelection(before, now) ||
      (context &&
        !sameSelection(context.effective[purpose], local?.[purpose])) ||
      !isDeepStrictEqual(
        saved[purpose],
        now?.source === target.scope ? now.model : undefined,
      )
    );
  });
  if (changed) return { status: "changed", effective } as const;

  const settings = { ...saved };
  for (const purpose of selected) settings[purpose] = model;
  try {
    await api.setSettings({ ...target, settings });
  } catch (error) {
    // A lost reply can follow a successful write. Read back without replay.
    const verified = await Promise.all([
      api.getSettings(target),
      api.effectiveSettings(origin),
    ]).catch(() => undefined);
    if (!verified) return { status: "unknown" } as const;
    const [actual, latest] = verified;
    if (
      !selected.every(
        (purpose) =>
          isDeepStrictEqual(actual[purpose], model) &&
          latest[purpose]?.source === target.scope &&
          isDeepStrictEqual(latest[purpose]?.model, model),
      )
    )
      return { status: "failed", effective: latest, error } as const;
  }
  return { status: "saved" } as const;
}

export function sameSelection(
  a: EffectiveModels[ModelPurpose],
  b: EffectiveModels[ModelPurpose],
) {
  return a?.source === b?.source && isDeepStrictEqual(a?.model, b?.model);
}

export async function changeModel(
  api: Pick<WorkspaceApi, "getSettings" | "effectiveSettings" | "setModel">,
  scope: SettingsScope,
  purpose: ModelPurpose,
  model: ModelRef | null,
  preview: EffectiveModels,
  related?: { scope: SettingsScope; effective: EffectiveModels },
) {
  const [saved, current, other] = await Promise.all([
    api.getSettings(scope),
    api.effectiveSettings(scope),
    related && api.effectiveSettings(related.scope),
  ]);
  const before = preview[purpose];
  if (
    before?.source === "host" ||
    !sameSelection(before, current[purpose]) ||
    !isDeepStrictEqual(
      saved[purpose],
      before?.source === scope.scope ? before.model : undefined,
    ) ||
    (related && !sameSelection(related.effective[purpose], other?.[purpose]))
  )
    return "changed";
  if (isDeepStrictEqual(saved[purpose], model ?? undefined)) return "unchanged";
  try {
    await api.setModel({ ...scope, purpose, model });
  } catch (error) {
    // Clearing an override can leave the same model effective. Verify the saved layer.
    const actual = await api.getSettings(scope).catch(() => undefined);
    if (!actual) return "unknown";
    if (!isDeepStrictEqual(actual[purpose], model ?? undefined)) throw error;
  }
  return "saved";
}
