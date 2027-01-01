import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { LoomError } from "../errors.ts";
import { providersFile } from "../paths.ts";
import { readConfig, writeConfig } from "../persistence/config.ts";
import {
  effortChoices,
  connectionFor,
  modelDirectory,
  templateFor,
} from "./catalog.ts";
import {
  providerQuery,
  saveInput,
  removeInput,
  providersSchema,
  type Model,
  type ProviderConnection,
  type ModelRef,
  type ProviderInfo,
  type ProviderConfig,
} from "./contracts.ts";
import { accountModels, providerSession } from "./auth.ts";
import { requireProject } from "../installations/project.ts";

function readProviders(dataDir: string) {
  return (
    readConfig(providersFile(dataDir), providersSchema) ?? {
      schemaVersion: 1 as const,
      providers: {},
    }
  );
}
export function getConnection(
  dataDir: string,
  { type, instance }: Pick<ModelRef, "type" | "instance">,
  data = readProviders(dataDir),
) {
  const config = data.providers[type]?.[instance];
  if (!config)
    throw new LoomError(
      "validation",
      `Connection not found: ${type}/${instance}`,
    );
  return { config, connection: connectionFor(dataDir, type, instance, config) };
}

type AccountDirectory = {
  accountKey: string;
  models?: Model[];
  error?: string;
};

function catalogStatus(
  account?: AccountDirectory,
): NonNullable<ProviderInfo["catalogStatus"]> {
  if (account?.error) return account.models ? "stale" : "error";
  return account?.models ? "synced" : "not_loaded";
}

export type ProviderStore = ReturnType<typeof createProviderStore>;

export function createProviderStore(
  dataDir: string,
  runtime = { providerSession, accountModels },
) {
  const accounts = new Map<string, AccountDirectory>();

  async function directory(
    connection: ProviderConnection,
    mode: "list" | "check" | "refresh" | "execute",
  ) {
    const { type, instance } = connection;
    const id = `${type}/${instance}`;
    const source = templateFor(type).catalog.source;
    const { status, accountKey } = await runtime.providerSession(connection);
    let account = accounts.get(id);
    if (
      account &&
      (status !== "authorized" || account.accountKey !== accountKey)
    ) {
      accounts.delete(id);
      account = undefined;
    }
    if (mode === "check" || mode === "execute") {
      if (status === "unavailable")
        throw new LoomError(
          "authorization",
          `System credential storage is unavailable for ${id}`,
        );
      if (status === "required")
        throw new LoomError(
          "authorization",
          `Authorize connection ${id} before running`,
        );
    }
    if (source !== "account") return { status, source };
    if (
      (mode === "refresh" || mode === "execute") &&
      status === "authorized" &&
      accountKey
    ) {
      try {
        account = {
          accountKey,
          models: await runtime.accountModels(connection),
        };
        accounts.set(id, account);
      } catch (error) {
        const failure =
          error instanceof LoomError
            ? error
            : new LoomError("execution", "Unable to read account models");
        account = { accountKey, ...account, error: failure.message };
        accounts.set(id, account);
        if (mode === "execute") throw failure;
      }
    }
    return { status, source, account };
  }

  async function inspect(
    type: string,
    instance: string,
    config: ProviderConfig,
    refresh = false,
  ): Promise<ProviderInfo> {
    const connection = connectionFor(dataDir, type, instance, config);
    const { authMethod, protocol, baseUrl } = connection;
    const { status, source, account } = await directory(
      connection,
      refresh ? "refresh" : "list",
    );
    return {
      type,
      instance,
      name: config.name ?? "默认",
      config,
      authMethod,
      protocol,
      baseUrl,
      status,
      ...modelDirectory(connection, config, account?.models),
      catalogSource: source,
      ...(source === "account" && {
        catalogStatus: catalogStatus(account),
        ...(account?.error && { catalogError: account.error }),
      }),
    };
  }
  async function listProviders(raw: unknown) {
    const query = providerQuery.parse(raw);
    const result: ProviderInfo[] = [];
    for (const [type, instances] of Object.entries(
      readProviders(dataDir).providers,
    )) {
      if (query.type !== undefined && query.type !== type) continue;
      for (const [instance, config] of Object.entries(instances)) {
        if (query.instance !== undefined && query.instance !== instance)
          continue;
        result.push(await inspect(type, instance, config, query.refresh));
      }
    }
    return result;
  }

  function checkPrevious(
    previous: ProviderConfig | undefined,
    current: ProviderConfig | undefined,
  ) {
    if (!current)
      throw new LoomError("validation", "Connection does not exist");
    if (previous && !isDeepStrictEqual(previous, current))
      throw new LoomError(
        "validation",
        "Connection settings changed. Reload and try again.",
      );
  }

  async function saveProvider(raw: unknown) {
    const {
      type,
      instance: specified,
      config,
      create,
      previous,
    } = saveInput.parse(raw);
    if (!create && !specified)
      throw new LoomError(
        "validation",
        "Specify the connection ID (instance) to update its settings",
      );
    const instance =
      specified ?? `p_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const data = readProviders(dataDir);
    const instances = data.providers[type] ?? {};
    if (create) {
      if (instances[instance])
        throw new LoomError(
          "validation",
          `Connection already exists: ${type}/${instance}`,
        );
    } else checkPrevious(previous, instances[instance]);
    connectionFor(dataDir, type, instance, config);
    if (create) accounts.delete(`${type}/${instance}`);
    instances[instance] = config;
    data.providers[type] = instances;
    writeConfig(providersFile(dataDir), data);
    return inspect(type, instance, config);
  }
  function removeProvider(raw: unknown) {
    const { type, instance, previous } = removeInput.parse(raw);
    const data = readProviders(dataDir);
    const group = data.providers[type];
    checkPrevious(previous, group?.[instance]);
    if (group) {
      delete group[instance];
      if (!Object.keys(group).length) delete data.providers[type];
    }
    writeConfig(providersFile(dataDir), data);
    accounts.delete(`${type}/${instance}`);
    return { status: "removed" as const };
  }

  // A single preview or admission resolves all its references against one
  // snapshot per connection. Execution always requests a fresh account list.
  function createModelResolver(
    mode: "list" | "check" | "execute" = "list",
    projectDir?: string,
  ) {
    let data: ReturnType<typeof readProviders> | undefined;
    let project: ReturnType<typeof requireProject> | undefined;
    const checked = new Map<string, AccountDirectory | undefined>();
    return async (ref: ModelRef, deferEffort = false) => {
      if (projectDir) project ??= requireProject(projectDir);
      const local = project?.providers?.[ref.type]?.[ref.instance];
      let connection: ProviderConnection;
      let config: ProviderConfig;
      if (local && projectDir) {
        const { apiKeyEnv, ...fields } = local;
        config = fields;
        connection = connectionFor(dataDir, ref.type, ref.instance, config);
        if (connection.authMethod === "chatgpt_oauth")
          throw new LoomError(
            "validation",
            "Use a global connection for subscription authentication.",
          );
        if ((connection.authMethod === "api_key") !== Boolean(apiKeyEnv))
          throw new LoomError(
            "validation",
            "Set apiKeyEnv for project connections that use an API key. Omit it for unauthenticated connections.",
          );
        if (apiKeyEnv)
          connection.projectKey = {
            directory: projectDir,
            variable: apiKeyEnv,
          };
      } else {
        data ??= readProviders(dataDir);
        ({ config, connection } = getConnection(dataDir, ref, data));
      }
      const account = templateFor(ref.type).catalog.source === "account";
      if (config.models && !Object.hasOwn(config.models, ref.model))
        throw new LoomError("validation", `Model is not enabled: ${ref.model}`);
      const id = `${ref.type}/${ref.instance}`;
      if (!checked.has(id)) {
        let snapshot: AccountDirectory | undefined;
        if (connection.projectKey) {
          if (
            (await runtime.providerSession(connection)).status !== "authorized"
          )
            throw new LoomError(
              "authorization",
              `Missing or unreadable ${connection.projectKey.variable} in project .env`,
            );
          if (account && mode === "execute")
            snapshot = {
              accountKey: id,
              models: await runtime.accountModels(connection),
            };
        } else if (!local && (mode !== "list" || accounts.has(id))) {
          snapshot = (await directory(connection, mode)).account;
        }
        checked.set(id, snapshot);
      }
      const snapshot = checked.get(id);
      const available = snapshot?.models;
      // Without an account snapshot a saved reference can only be checked
      // against local metadata. This provisional ID never enters the directory.
      const { models } = modelDirectory(
        connection,
        config,
        account && mode !== "execute" && !available
          ? [{ id: ref.model }]
          : available,
      );
      const model = models.find((m) => m.id === ref.model);
      if (!model)
        throw new LoomError(
          "validation",
          `Model is not available on ${ref.type}/${ref.instance}: ${ref.model}`,
          account
            ? { details: { catalogStatus: catalogStatus(snapshot) } }
            : undefined,
        );
      const effort = ref.options?.reasoningEffort;
      if (!deferEffort && effort != null) {
        const levels = effortChoices(model);
        if (levels && !levels.includes(effort))
          throw new LoomError(
            "validation",
            `Unsupported reasoning effort for ${ref.model}: ${effort}`,
          );
      }
      return {
        ...model,
        connection,
        ref,
        ...(account && { catalogStatus: catalogStatus(snapshot) }),
      };
    };
  }

  return { listProviders, saveProvider, removeProvider, createModelResolver };
}
