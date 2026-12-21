import type { KernelClient } from "@intloom/kernel/client";
import type {
  Model,
  ProviderCatalog,
  ProviderInfo,
  ProviderInstance,
} from "@intloom/kernel/protocol";
import {
  buildCommand,
  buildRouteMap,
  type CommandContext,
  type StricliProcess,
} from "@stricli/core";
import { selectProviderModels } from "../operations/provider.ts";
import { isTerminal } from "../i18n/resolve.ts";
import { readJsonInput } from "../input.ts";
import { clientFor, location } from "./client.ts";
import { CommandInputError } from "./errors.ts";
import { messages as m } from "./messages.ts";
import {
  type Common,
  cli,
  common,
  flag,
  option,
  providerInstance,
  providerType,
} from "./options.ts";
import { perform, report, UsageError } from "./receipt.ts";
import { action, type Line } from "./terminal.ts";

const template = {
  kind: "tuple",
  parameters: [{ ...providerType, optional: true }],
} as const;
const connection = {
  kind: "tuple",
  parameters: [providerType, providerInstance],
} as const;

function catalogText({ providers }: ProviderCatalog, detailed: boolean) {
  const lines: string[] = [];
  for (const [type, entry] of Object.entries(providers)) {
    lines.push(
      `${type}  ${entry.name}  (${m.providerSources[entry.catalog.source]})`,
    );
    if (!detailed) continue;
    for (const [key, field] of Object.entries(entry.fields)) {
      const value = field.fixed
        ? `${field.fixed}  (${m.providerFixed})`
        : [
            field.choices?.join(" | ") ?? field.type,
            field.default
              ? `${m.byDefault} ${field.default}`
              : field.required
                ? m.required
                : m.optional,
            field.advanced && m.providerAdvanced,
          ]
            .filter(Boolean)
            .join("  ");
      lines.push(`  ${key}  ${value}`);
    }
    for (const [protocol, models] of Object.entries(
      entry.catalog.modelsByProtocol,
    ))
      lines.push(`  ${protocol}  ${Object.keys(models).join(m.listSep)}`);
  }
  return lines;
}

async function lookup(
  client: KernelClient,
  type: string,
  instance: string,
  signal: AbortSignal,
  refresh = false,
) {
  const [info] = await client.call(
    "listProviders",
    { type, instance, refresh },
    signal,
  );
  if (!info) throw new CommandInputError((t) => t.providerMissing);
  return info;
}

function summary(info: ProviderInfo) {
  const status = {
    authorized: m.providerAuthorized,
    required: m.providerRequired,
    none: m.providerAnonymous,
    unavailable: m.unavailable,
  };
  return [
    info.type,
    info.instance,
    info.config.name ?? m.byDefault,
    status[info.status],
    m.providerSources[info.catalogSource],
    info.catalogStatus && m.catalogStatus[info.catalogStatus],
  ]
    .filter(Boolean)
    .join("  ");
}

function refreshHint(flags: Common, type: string, instance: string) {
  return action(
    m.next,
    cli(flags, "provider", "models", type, instance, "--refresh"),
  );
}

function modelText(model: Model) {
  const effort =
    model.capabilities?.reasoning === false
      ? undefined
      : model.parameters?.reasoningEffort;
  return [
    model.id,
    model.name,
    ...Object.entries(model.capabilities ?? {}).map(
      ([key, value]) => `${key}=${value}`,
    ),
    ...Object.entries(model.limits ?? {}).map(
      ([key, value]) => `${key}=${value}`,
    ),
    effort?.choices.length && `reasoningEffort=${effort.choices.join("|")}`,
    effort?.default && `(${m.catalogDefault} ${effort.default})`,
  ]
    .filter(Boolean)
    .join("  ");
}

function inspect(modelsOnly: boolean) {
  return buildCommand({
    docs: { brief: modelsOnly ? m.providerModels : m.providerShow },
    parameters: {
      flags: { ...common, refresh: flag(m.providerRefresh) },
      positional: connection,
    },
    func(
      this: CommandContext,
      flags: Common & { refresh: boolean },
      type: string,
      instance: string,
    ) {
      return perform(this.process, "provider", flags, async (signal) => {
        const client = await clientFor(
          flags,
          signal,
          flags.refresh ? "auto" : "read",
        );
        const info = await lookup(
          client,
          type,
          instance,
          signal,
          flags.refresh,
        );
        const {
          status,
          models,
          candidates,
          catalogSource,
          catalogStatus,
          catalogError,
        } = info;
        const needsRefresh =
          catalogSource === "account" && catalogStatus !== "synced";
        const data = modelsOnly
          ? {
              type,
              instance,
              status,
              models,
              candidates,
              catalogSource,
              catalogStatus,
              catalogError,
            }
          : info;
        return report(
          flags,
          "provider",
          data,
          () => {
            const lines: Line[] = [summary(info)];
            if (!modelsOnly) {
              lines.push(
                `${info.baseUrl}  ${info.protocol}  ${info.authMethod}`,
              );
              if (info.config.organizationId)
                lines.push(`organizationId  ${info.config.organizationId}`);
              if (info.config.projectId)
                lines.push(`projectId  ${info.config.projectId}`);
            }
            if (catalogError) lines.push(`${m.modelWarning}  ${catalogError}`);
            if (!needsRefresh || catalogStatus === "stale")
              lines.push(
                `${m.providerEnabled}  ${models.length}`,
                ...models.map(modelText),
              );
            if (modelsOnly) {
              const enabled = new Set(models.map((model) => model.id));
              const others = candidates.filter(
                (model) => !enabled.has(model.id),
              );
              if (others.length)
                lines.push(m.providerCandidates, ...others.map(modelText));
            }
            if (status === "required")
              lines.push(
                action(m.next, cli(flags, "provider", "login", type, instance)),
              );
            else if (status === "authorized" && needsRefresh)
              lines.push(refreshHint(flags, type, instance));
            return lines;
          },
          flags.refresh && needsRefresh ? 1 : 0,
        );
      });
    },
  });
}

const editFlags = {
  ...common,
  name: option("NAME", m.providerName),
  baseUrl: option("URL", m.providerUrl),
  authMethod: option("METHOD", m.providerAuth),
  protocol: option("PROTOCOL", m.providerProtocol),
  organizationId: option("ID", m.providerOrg),
  projectId: option("ID", m.providerProject),
  model: { ...option("MODEL", m.providerModel), variadic: true },
  allModels: flag(m.providerAllModels),
  noModels: flag(m.providerNoModels),
  inputFile: option("FILE", m.providerFile),
} as const;
type EditFlags = Common & {
  id?: string;
  name?: string;
  baseUrl?: string;
  authMethod?: string;
  protocol?: string;
  organizationId?: string;
  projectId?: string;
  model?: readonly string[];
  allModels: boolean;
  noModels: boolean;
  inputFile?: string;
};

function save(
  io: StricliProcess,
  flags: EditFlags,
  type: string,
  instance?: string,
) {
  return perform(io, "provider", flags, async (signal) => {
    const {
      name,
      baseUrl,
      authMethod,
      protocol,
      organizationId,
      projectId,
      inputFile,
      model,
      allModels,
      noModels,
    } = flags;
    const edits = Object.fromEntries(
      Object.entries({
        name,
        baseUrl,
        authMethod,
        protocol,
        organizationId,
        projectId,
      }).filter(([, value]) => value !== undefined),
    );
    const modes = [model?.length, allModels, noModels].filter(Boolean).length;
    if (modes > 1) throw new UsageError((t) => t.providerModelConflict);
    const changed = modes || Object.keys(edits).length;
    if (inputFile && changed)
      throw new UsageError((t) => t.providerFileConflict);
    if (instance && !inputFile && !changed)
      throw new UsageError((t) => t.providerEditMissing);
    const input = inputFile
      ? await readJsonInput(undefined, inputFile, process.stdin, signal)
      : {
          ...edits,
          ...(model?.length || noModels
            ? {
                models: Object.fromEntries((model ?? []).map((id) => [id, {}])),
              }
            : {}),
        };
    // Reject credential fields and embedded URL credentials before contacting Kernel.
    const { providerInstanceSchema } = await import("@intloom/kernel/protocol");
    const parsed = providerInstanceSchema.safeParse(input);
    if (!parsed.success) throw new CommandInputError((t) => t.providerObject);
    const client = await clientFor(flags, signal);
    const previous = instance
      ? (await lookup(client, type, instance, signal)).config
      : undefined;
    let config: ProviderInstance;
    if (inputFile) config = parsed.data;
    else {
      const { models, ...fields } = parsed.data;
      config = { ...previous, ...fields };
      if (allModels) {
        const catalog = await client.call("providerCatalog", {}, signal);
        const source = catalog.providers[type]?.catalog.source;
        config = selectProviderModels(
          config,
          source === "manual" ? "manual" : "follow",
        );
      } else if (models) {
        config = selectProviderModels(config, Object.keys(models));
      }
    }
    const result = await client.call(
      "saveProvider",
      {
        type,
        instance: instance ?? flags.id,
        create: !instance,
        previous,
        config,
      },
      signal,
    );
    return report({ ...flags, mark: "done" }, "provider", result, () => {
      const next = result.status === "required" ? "login" : "models";
      return [
        `${m.providerSaved}  ${summary(result)}`,
        action(m.next, cli(flags, "provider", next, type, result.instance)),
      ];
    });
  });
}

function authorize(
  io: StricliProcess,
  operation: "login" | "logout",
  flags: Common & { stdin?: boolean },
  type: string,
  instance: string,
) {
  return perform(io, "provider", flags, async (signal) => {
    const client = await clientFor(flags, signal);
    const { authMethod, catalogSource } = await lookup(
      client,
      type,
      instance,
      signal,
    );
    if (authMethod === "none") throw new UsageError((t) => t.providerNoAuth);
    if (operation === "login") {
      if (flags.stdin && (authMethod !== "api_key" || process.stdin.isTTY))
        throw new UsageError((t) => t.providerPipeOnly);
      if (flags.json || !isTerminal) {
        if (authMethod === "chatgpt_oauth")
          throw new UsageError((t) => t.providerBrowser);
        if (!flags.stdin) throw new UsageError((t) => t.providerPipeRequired);
      }
    }
    const { authorizeProvider } = await import("@intloom/kernel/client");
    signal.throwIfAborted();
    await authorizeProvider({
      ...location(flags),
      type,
      instance,
      action: operation,
      stdin: !!flags.stdin,
    });
    if (operation === "login" && catalogSource === "account") {
      // Authorization is already saved. A failed catalog request can be retried independently.
      const refreshed = await lookup(
        client,
        type,
        instance,
        signal,
        true,
      ).catch(() => undefined);
      const catalogStatus = refreshed?.catalogStatus ?? "error";
      return report(
        { ...flags, mark: "done" },
        "provider",
        {
          type,
          instance,
          status: "authorized",
          catalogSource,
          catalogStatus,
          catalogError: refreshed?.catalogError,
        },
        () => {
          const lines: Line[] = [
            `${m.providerAuthorized}  ${type}  ${instance}`,
          ];
          if (refreshed && catalogStatus === "synced") {
            lines.push(
              `${m.providerSources.account}  ${m.catalogStatus.synced}  ${m.providerEnabled}  ${refreshed.models.length}`,
              action(m.next, cli(flags, "provider", "models", type, instance)),
            );
          } else {
            lines.push(`${m.modelWarning}  ${m.catalogStatus[catalogStatus]}`);
            if (refreshed?.catalogError) lines.push(refreshed.catalogError);
            lines.push(refreshHint(flags, type, instance));
          }
          return lines;
        },
      );
    }
    const status = operation === "login" ? "authorized" : "signed_out";
    return report(
      { ...flags, mark: "done" },
      "provider",
      { type, instance, status },
      () =>
        `${operation === "login" ? m.providerAuthorized : m.providerSignedOut}  ${type}  ${instance}`,
    );
  });
}

export const provider = buildRouteMap({
  docs: { brief: m.provider },
  routes: {
    catalog: buildCommand({
      docs: { brief: m.providerCatalog },
      parameters: { flags: common, positional: template },
      func(this: CommandContext, flags: Common, type?: string) {
        return perform(this.process, "provider", flags, async (signal) => {
          const client = await clientFor(flags, signal, "read");
          const catalog = await client.call("providerCatalog", {}, signal);
          if (type) {
            const entry = catalog.providers[type];
            if (!Object.hasOwn(catalog.providers, type) || !entry)
              throw new CommandInputError((t) => t.providerUnknown);
            catalog.providers = { [type]: entry };
          }
          return report(flags, "provider", catalog, () =>
            catalogText(catalog, !!type),
          );
        });
      },
    }),
    list: buildCommand({
      docs: { brief: m.providerList },
      parameters: { flags: common, positional: template },
      func(this: CommandContext, flags: Common, type?: string) {
        return perform(this.process, "provider", flags, async (signal) => {
          const client = await clientFor(flags, signal, "read");
          const entries = await client.call("listProviders", { type }, signal);
          return report(flags, "provider", entries, () =>
            entries.length ? entries.map(summary) : m.providerEmpty,
          );
        });
      },
    }),
    show: inspect(false),
    models: inspect(true),
    add: buildCommand({
      docs: { brief: m.providerAdd },
      parameters: {
        flags: { ...editFlags, id: option("ID", m.providerId) },
        positional: { kind: "tuple", parameters: [providerType] },
      },
      func(this: CommandContext, flags: EditFlags, type: string) {
        return save(this.process, flags, type);
      },
    }),
    update: buildCommand({
      docs: { brief: m.providerUpdate },
      parameters: { flags: editFlags, positional: connection },
      func(
        this: CommandContext,
        flags: Omit<EditFlags, "id">,
        type: string,
        instance: string,
      ) {
        return save(this.process, flags, type, instance);
      },
    }),
    remove: buildCommand({
      docs: { brief: m.providerRemove },
      parameters: { flags: common, positional: connection },
      func(
        this: CommandContext,
        flags: Common,
        type: string,
        instance: string,
      ) {
        return perform(this.process, "provider", flags, async (signal) => {
          const client = await clientFor(flags, signal);
          const { config } = await lookup(client, type, instance, signal);
          const result = await client.call(
            "removeProvider",
            { type, instance, previous: config },
            signal,
          );
          return report(
            { ...flags, mark: "done" },
            "provider",
            result,
            () => `${m.providerRemoved}  ${type}  ${instance}`,
          );
        });
      },
    }),
    login: buildCommand({
      docs: { brief: m.providerLogin },
      parameters: {
        flags: { ...common, stdin: flag(m.providerStdin) },
        positional: connection,
      },
      func(
        this: CommandContext,
        flags: Common & { stdin: boolean },
        type: string,
        instance: string,
      ) {
        return authorize(this.process, "login", flags, type, instance);
      },
    }),
    logout: buildCommand({
      docs: { brief: m.providerLogout },
      parameters: { flags: common, positional: connection },
      func(
        this: CommandContext,
        flags: Common,
        type: string,
        instance: string,
      ) {
        return authorize(this.process, "logout", flags, type, instance);
      },
    }),
  },
});
