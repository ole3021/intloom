import { isDeepStrictEqual } from "node:util";
import {
  selectPurpose,
  type ModelPurpose,
  type ModelRef,
  type ModelSelection,
  type RecordedModelPurpose,
  type RunEffort,
  type ProviderInfo,
  type SettingsScope,
} from "@intloom/kernel/protocol";
import { useState } from "react";
import type { Loaded, WorkspaceApi } from "../../operations/workspace.ts";
import type { ModelTarget } from "../navigation.ts";
import { useRead } from "../read.ts";
import { t } from "../ui/messages.ts";

export const purposes: ModelPurpose[] = ["default", "reasoning", "coding"];

export function purposeSteps(
  loaded: Loaded | undefined,
  purpose: RecordedModelPurpose,
  effective = loaded?.effectiveModels ?? {},
) {
  return (loaded?.effortPlan ?? []).flatMap((entry) =>
    entry.step && selectPurpose(entry.modelPurpose, effective) === purpose
      ? [entry.step]
      : [],
  );
}

function scopeOf({ loom }: Loaded): SettingsScope {
  if ("projectDir" in loom && loom.projectDir)
    return { scope: "project", projectDir: loom.projectDir };
  return { scope: "loom", loom };
}

export function pendingProvider(
  model: ModelSelection | undefined,
  providers: ProviderInfo[],
) {
  if (!model || !("type" in model)) return;
  return providers.find(
    (info) =>
      info.type === model.type &&
      info.instance === model.instance &&
      (info.status === "required" || info.status === "unavailable"),
  );
}

function requiredReferences({ requiredModels, effectiveModels }: Loaded) {
  const refs = new Map<string, ModelRef>();
  for (const key of requiredModels) {
    const ref = effectiveModels?.[selectPurpose(key, effectiveModels)]?.model;
    if (ref && "type" in ref) refs.set(`${ref.type}/${ref.instance}`, ref);
  }
  return refs.values();
}

export function pendingConnection(loaded: Loaded, providers: ProviderInfo[]) {
  for (const model of requiredReferences(loaded)) {
    const pending = pendingProvider(model, providers);
    if (pending) return pending;
  }
}

export function useModelStatus(
  loaded: Loaded | undefined,
  api: WorkspaceApi,
  draft?: { reasoningEffort: RunEffort | undefined },
) {
  const [revision, setRevision] = useState(0);
  const preview = useRead(
    JSON.stringify([loaded?.loom, draft, revision]),
    loaded?.requiredModels.length
      ? async () => {
          const current = await loadTarget(api, {
            loom: loaded.loom,
            reasoningEffort: draft?.reasoningEffort,
          });
          if (!draft) return { loaded: current };
          const providers = await Promise.all(
            Array.from(requiredReferences(current), ({ type, instance }) =>
              api.listProviders({ type, instance }),
            ),
          );
          return {
            loaded: current,
            pending: pendingConnection(current, providers.flat()),
          };
        }
      : undefined,
  );
  return {
    loaded: preview.data?.loaded ?? loaded,
    pending: preview.data?.pending,
    error: preview.error,
    loading: !!loaded?.requiredModels.length && !preview.data && !preview.error,
    // Discard the previous preview before leaving Setup. Activity restores its state on return.
    invalidate: () => setRevision((value) => value + 1),
  };
}

async function loadTarget(api: WorkspaceApi, target: ModelTarget) {
  if (!("loom" in target)) return api.loadLoom(target);
  const { loom, reasoningEffort } = target;
  if (loom.source === "installed") throw new Error(t.bindingChanged);
  const loaded = await api.loadLoom({
    ...(loom.source === "local-build"
      ? { directory: loom.directory }
      : {
          name: loom.name,
          ...(loom.projectDir && { projectDir: loom.projectDir }),
        }),
    ...(reasoningEffort && { reasoningEffort }),
  });
  if (
    loaded.loom.name !== loom.name ||
    loaded.loom.source !== loom.source ||
    loaded.loom.directory !== loom.directory ||
    (loom.buildId !== undefined && loaded.loom.buildId !== loom.buildId)
  )
    throw new Error(t.bindingChanged);
  return loaded;
}

const globalScope = { scope: "global" } as const;

export async function readSettings(
  api: WorkspaceApi,
  target?: ModelTarget,
  editGlobal = false,
  projectDir?: string,
) {
  const loaded = target && (await loadTarget(api, target));
  const scope: SettingsScope = loaded
    ? scopeOf(loaded)
    : projectDir
      ? { scope: "project", projectDir }
      : globalScope;
  const local = scope.scope !== "global";
  const [catalog, providers, saved, effective, global, globalEffective] =
    await Promise.all([
      api.providerCatalog(),
      api.listProviders(),
      api.getSettings(scope),
      loaded?.effectiveModels ?? api.effectiveSettings(scope),
      local ? api.getSettings(globalScope) : undefined,
      local ? api.effectiveSettings(globalScope) : undefined,
    ]);
  return {
    loaded,
    catalog,
    providers,
    saved,
    global: global ?? saved,
    globalEffective: globalEffective ?? effective,
    editGlobal: editGlobal && local,
    effective,
    scope,
    required: new Set(
      loaded?.requiredModels.map((key) => selectPurpose(key, effective)),
    ),
  };
}
export type SettingsData = Awaited<ReturnType<typeof readSettings>>;

export function editing(data: SettingsData) {
  return data.editGlobal
    ? {
        scope: globalScope,
        saved: data.global,
        effective: data.globalEffective,
      }
    : { scope: data.scope, saved: data.saved, effective: data.effective };
}

export function matches(query: string, ...fields: (string | undefined)[]) {
  const text = fields.join(" ").toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => text.includes(term));
}

export function connectionLabel(info: ProviderInfo, providers: ProviderInfo[]) {
  const name = info.config.name ?? t.defaultInstance;
  const same = providers.filter(
    (p) => (p.config.name ?? t.defaultInstance) === name,
  );
  if (same.length < 2) return name;
  const id = same.some(
    (p) => p.instance === info.instance && p.type !== info.type,
  )
    ? `${info.type}/${info.instance}`
    : info.instance;
  return `${name} / ${id}`;
}

export function providerName(info: ProviderInfo) {
  return `${info.config.name ?? t.defaultInstance} · ${info.instance}`;
}
export function catalogStatus(info: ProviderInfo) {
  if (!info.catalogStatus) return;
  return info.catalogStatus === "synced" && info.candidates.length === 0
    ? t.emptyCatalog
    : t.catalogStatus[info.catalogStatus];
}
export function modelName(model: ModelSelection, providers: ProviderInfo[]) {
  if ("id" in model) return model.id;
  const connection = connectionFor(model, providers);
  const candidate = connection?.models.find((m) => m.id === model.model);
  const level = model.options?.reasoningEffort;
  return [
    candidate?.name ?? model.model,
    level === null ? t.serviceDefault : (level ?? t.automatic),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function selectable(provider: ProviderInfo) {
  return (
    (provider.status === "none" || provider.status === "authorized") &&
    (provider.catalogSource !== "account" ||
      provider.catalogStatus === "synced") &&
    provider.models.length > 0
  );
}

export function connectionFor(
  model: ModelSelection | undefined,
  providers: ProviderInfo[],
) {
  if (!model || !("type" in model)) return;
  return providers.find(
    (p) => p.type === model.type && p.instance === model.instance,
  );
}

export function describeModel(
  model: ModelSelection | undefined,
  providers: ProviderInfo[],
) {
  if (!model) return t.notSet;
  if ("id" in model) return model.id;
  const provider = connectionFor(model, providers);
  return [
    modelName(model, providers),
    provider ? connectionLabel(provider, providers) : model.instance,
  ].join(" · ");
}

export function modelAddress(model: ModelSelection | undefined) {
  return model && "type" in model
    ? [model.type, model.instance, model.model].join(" / ")
    : "";
}

export async function connectionUnchanged(
  api: Pick<WorkspaceApi, "listProviders">,
  provider: ProviderInfo,
  model?: string,
) {
  const { type, instance } = provider;
  const fresh = (await api.listProviders({ type, instance })).find(
    (p) => p.type === type && p.instance === instance,
  );
  return (
    !!fresh &&
    isDeepStrictEqual(fresh.config, provider.config) &&
    (!model || (selectable(fresh) && fresh.models.some((m) => m.id === model)))
  );
}
