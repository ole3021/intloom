import { LoomError } from "../errors.ts";
import { checkTarget } from "./target.ts";
import catalog from "./provider-catalog.json" with { type: "json" };
import {
  catalogSchema,
  connectionSchema,
  type Model,
  type ProviderInstance,
  type ProviderConnection,
} from "./contracts.ts";

export const providerCatalog = catalogSchema.parse(catalog);

export function templateFor(type: string) {
  const template =
    Object.hasOwn(providerCatalog.providers, type) &&
    providerCatalog.providers[type];
  if (!template)
    throw new LoomError("validation", `Unknown provider template: ${type}`);
  return template;
}

export function connectionFor(
  dataDir: string,
  type: string,
  instance: string,
  config: ProviderInstance,
): ProviderConnection {
  const { fields, catalog } = templateFor(type);
  const values: Record<string, string> = {};
  const { name: _, models, modelHints, ...supplied } = config;
  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(fields, key))
      throw new LoomError(
        "validation",
        `Unsupported field for ${type}: ${key}`,
      );
  }
  for (const [key, field] of Object.entries(fields)) {
    const value =
      supplied[key as keyof typeof supplied] ?? field.fixed ?? field.default;
    if (value === undefined) {
      if (field.required)
        throw new LoomError("validation", `Missing provider field: ${key}`);
      continue;
    }
    if (
      (field.fixed !== undefined && value !== field.fixed) ||
      (field.choices && !field.choices.includes(value))
    )
      throw new LoomError("validation", `Invalid provider field: ${key}`);
    values[key] = value;
  }
  const connection = connectionSchema.parse({
    dataDir,
    type,
    instance,
    ...values,
  });
  checkTarget(connection, catalog.source);
  if (catalog.source === "manual" && modelHints)
    throw new LoomError(
      "validation",
      "Use models to configure a manual provider",
    );
  return connection;
}

export function effortChoices(model: Model) {
  return model.capabilities?.reasoning === false
    ? []
    : model.parameters?.reasoningEffort?.choices;
}

function mergeModel(base: Model, override?: Partial<Model>): Model {
  if (!override) return base;
  const model = { ...base, ...override };
  if (override.capabilities)
    model.capabilities = { ...base.capabilities, ...override.capabilities };
  if (override.limits) model.limits = { ...base.limits, ...override.limits };
  if (override.parameters)
    model.parameters = { ...base.parameters, ...override.parameters };
  return model;
}

export function modelDirectory(
  connection: ProviderConnection,
  config: ProviderInstance,
  account?: readonly Model[],
) {
  const { catalog } = templateFor(connection.type);
  const entries = catalog.modelsByProtocol[connection.protocol] ?? {};
  const synced = new Map(
    catalog.source === "account" ? account?.map((m) => [m.id, m]) : [],
  );
  const ids =
    catalog.source === "shared" ? Object.keys(entries) : [...synced.keys()];
  const candidates = ids.map((id) =>
    mergeModel({ id, ...entries[id] }, synced.get(id)),
  );
  const visible = new Set(ids);
  const overrides = config.models ?? config.modelHints;
  const selected = config.models ? Object.keys(config.models) : ids;
  const models: Model[] = [];
  for (const id of selected) {
    if (
      !visible.has(id) &&
      (catalog.source === "account" || !catalog.allowManualIds)
    )
      continue;
    const edit = overrides?.[id];
    const model = mergeModel(
      mergeModel({ id, ...entries[id] }, edit),
      synced.get(id),
    );
    if (edit?.name) model.name = edit.name;
    models.push(model);
  }
  return { candidates, models };
}
