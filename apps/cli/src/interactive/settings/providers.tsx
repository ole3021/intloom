import { useTerminalDimensions } from "@opentui/react";
import { useState } from "react";
import type { ProviderInfo, ProviderInstance } from "@intloom/kernel/protocol";
import { describeError } from "../../i18n/common.ts";
import { color, Line } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { useProviderAuthorization } from "./connect.tsx";
import { Connection, EnabledModels } from "./connection.tsx";
import {
  Confirm,
  List,
  tabKey,
  type Section,
  type Option,
} from "./controls.tsx";
import {
  catalogStatus,
  editing,
  connectionLabel,
  matches,
  providerName,
} from "./data.ts";
import { SearchResults } from "./search.tsx";
import { ProviderDetails } from "./provider-details.tsx";
import { impact, references, referenceSummary } from "./references.ts";
import { plain } from "../session/model.ts";

const m = t.providerManagement;

function catalogSummary(info: ProviderInfo) {
  const { models, candidates, catalogSource, catalogStatus: status } = info;
  if (catalogSource === "manual")
    return `${m.manual} · ${t.guide.count(models.length)}`;
  if (catalogSource === "account" && status !== "synced" && status !== "stale")
    return catalogStatus(info);
  const available = new Set(candidates.map((model) => model.id));
  const extra = models.filter((model) => !available.has(model.id)).length;
  return [
    catalogSource === "account" ? catalogStatus(info) : m.builtin,
    `${models.length - extra}/${available.size}`,
    extra && m.extra(extra),
  ]
    .filter(Boolean)
    .join(" · ");
}

type Panel =
  | { page: "templates" | "help" }
  | { page: "create"; type: string }
  | {
      page:
        | "edit"
        | "models"
        | "delete"
        | "login"
        | "logout"
        | "actions"
        | "usage";
      info: ProviderInfo;
    };

export function Providers({
  guide,
  canGuide,
  data,
  api,
  busy,
  perform,
  toggle,
  back,
  refresh,
  providerView,
}: Section) {
  const { providers, catalog } = data;
  const [panel, setPanel] = useState<Panel>();
  const { width, height } = useTerminalDimensions();
  const [query, setQuery] = useState(providerView.query);
  const [draft, setDraft] = useState<string>();
  const { focus } = providerView;
  function filter(value: string) {
    providerView.query = value;
    setQuery(value);
  }
  const { scope } = editing(data);
  const target = t.applyModels.targets[scope.scope];
  const authorize = useProviderAuthorization(api);
  const templates = catalog.providers;
  const close = () => setPanel(undefined);
  const add = () => setPanel({ page: "templates" });
  const provider = panel && "info" in panel ? panel.info : undefined;
  const type = provider?.type ?? (panel?.page === "create" ? panel.type : "");
  const template = templates[type];
  function save(instance: string, config: ProviderInstance) {
    perform(async () => {
      const result = await api.saveProvider({
        type,
        ...(instance && { instance }),
        config,
        create: !provider,
        ...(provider && { previous: provider.config }),
      });
      providerView.focus = `${type}/${result.instance}`;
      if (!matches(query, providerName(result), type, template?.name))
        filter("");
      close();
      return [
        t.saved,
        panel?.page === "models" && t.enabledModels,
        providerName(result),
        t.authState[result.status],
      ]
        .filter(Boolean)
        .join(" · ");
    });
  }
  async function refreshAccount(instance: string) {
    const [result] = await api.listProviders({ type, instance, refresh: true });
    if (!result) throw new Error(t.notFound);
    close();
    return [
      catalogStatus(result),
      result.catalogError ?? `${result.models.length} ${t.enabledModels}`,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (panel?.page === "help")
    return (
      <ProviderDetails
        title={t.help}
        description={[
          t.details,
          `/ ${m.search}`,
          t.providerKeys,
          ...(canGuide ? [`g ${t.guide.batch}`] : []),
          t.guide.advanced,
          t.settingsTabs,
          t.refresh,
        ].join("\n")}
        close={close}
      />
    );
  if (panel?.page === "templates")
    return (
      <>
        <Line fg={color.focus}>{t.selectTemplate}</Line>
        <List
          key="templates"
          rows={Object.entries(templates).map(([key, item]) => ({
            id: key,
            label: item.name,
            detail: item.fields.baseUrl?.fixed ?? t.urlHint,
            pick: () => setPanel({ page: "create", type: key }),
          }))}
          onBack={close}
          hints={[t.choose, t.select]}
        />
      </>
    );
  if ((panel?.page === "edit" || panel?.page === "create") && template)
    return (
      <Connection
        data={data}
        template={template}
        info={provider}
        back={provider ? close : add}
        save={save}
        busy={busy}
      />
    );
  if (provider && template) {
    const { instance, config } = provider;
    const title = `${template.name} · ${providerName(provider)}`;
    const connection = `${title}\n${provider.baseUrl} · ${provider.protocol}`;
    const refs = references(data, provider);
    const effects = impact(data, refs);
    if (panel?.page === "models")
      return (
        <EnabledModels
          data={data}
          template={template}
          info={provider}
          busy={busy}
          back={close}
          save={(updated) => save(instance, updated)}
        />
      );
    if (panel?.page === "delete")
      return (
        <Confirm
          busy={busy}
          question={`${connection}\n${t.removeConfirm}\n${effects}`}
          back={close}
          accept={() =>
            perform(async () => {
              await api.removeProvider({ type, instance, previous: config });
              close();
              return t.removed;
            })
          }
        />
      );
    if (panel?.page === "login" || panel?.page === "logout") {
      const action = panel.page;
      return (
        <Confirm
          busy={busy}
          question={`${connection}\n${action === "login" ? t.loginConfirm : t.logoutConfirm}\n${effects}`}
          back={close}
          accept={() =>
            perform(async () => {
              await authorize(provider, action);
              if (action === "login" && provider.catalogSource === "account") {
                try {
                  return await refreshAccount(instance);
                } catch (error) {
                  close();
                  return `${t.authState.authorized} · ${t.catalogStatus.error} · ${describeError(error)}`;
                }
              }
              close();
              return t.updated;
            })
          }
        />
      );
    }
    const actions: Option[] = [
      {
        label: t.editConnection,
        detail: provider.baseUrl,
        pick: () => setPanel({ page: "edit", info: provider }),
      },
      {
        label: t.enabledModels,
        detail:
          provider.models.map((m) => m.name ?? m.id).join(", ") || t.noModels,
        pick: () => setPanel({ page: "models", info: provider }),
      },
    ];
    if (provider.authMethod !== "none") {
      actions.push({
        label: t.login,
        detail: t.authState[provider.status],
        pick: () => setPanel({ page: "login", info: provider }),
      });
      if (provider.status === "authorized")
        actions.push({
          label: t.logout,
          detail: t.logoutConfirm,
          pick: () => setPanel({ page: "logout", info: provider }),
        });
    }
    if (canGuide)
      actions.push({ label: t.guide.batch, pick: () => guide({ provider }) });
    actions.push({
      label: `${m.direct} · ${refs.length}`,
      detail: referenceSummary(refs) || m.none,
      pick: () => setPanel({ page: "usage", info: provider }),
    });
    if (panel?.page === "usage")
      return (
        <ProviderDetails
          title={title}
          description={effects}
          close={() => setPanel({ page: "actions", info: provider })}
        />
      );
    if (
      provider.catalogSource === "account" &&
      provider.status === "authorized"
    )
      actions.push({
        label: t.loadAccount,
        detail: provider.catalogError ?? t.accountHint,
        pick: () => perform(() => refreshAccount(instance)),
      });
    actions.push({
      label: t.remove,
      detail: t.removeConfirm,
      pick: () => setPanel({ page: "delete", info: provider }),
    });
    return (
      <>
        <Line fg={color.focus}>{title}</Line>
        <Line fg={color.muted}>
          {[
            t.authState[provider.status],
            catalogSummary(provider),
            provider.protocol,
          ].join(" · ")}
        </Line>
        <Line fg={color.muted}>
          {provider.catalogSource === "shared"
            ? t.guide.shared
            : provider.baseUrl}
        </Line>
        <List
          key="actions"
          reserved={13}
          rows={actions}
          busy={busy}
          hints={[t.choose, t.select]}
          onBack={close}
        />
      </>
    );
  }
  const filtered = providers.filter((info) =>
    matches(
      draft ?? query,
      providerName(info),
      info.type,
      templates[info.type]?.name,
    ),
  );
  const compact = width < 68 || height < 18;
  const rows: Option[] = filtered.map((info) => {
    const templateName = templates[info.type]?.name ?? info.type;
    const refs = references(data, info);
    const follow = info.catalogSource !== "manual" && !info.config.models;
    const identity = `${info.type}/${info.instance}`;
    const name = connectionLabel(info, providers);
    return {
      id: identity,
      label: [
        name,
        !compact && width >= 88 && templateName,
        t.authState[info.status],
        catalogSummary(info),
      ]
        .filter(Boolean)
        .join(" · "),
      detail: [
        width < 88 ? identity : info.instance,
        follow ? t.followCatalog : t.selectedOnly,
        refs.length && referenceSummary(refs),
      ]
        .filter(Boolean)
        .join(" · "),
      pick() {
        providerView.focus = identity;
        setPanel({ page: "actions", info });
      },
    };
  });
  if (draft !== undefined)
    return (
      <SearchResults
        label={m.search}
        value={draft}
        summary={rows.length ? String(rows.length) : t.noResults}
        rows={rows}
        onInput={setDraft}
        onSubmit={(value) => {
          filter(value);
          setDraft(undefined);
        }}
        back={() => setDraft(undefined)}
      />
    );
  if (!query)
    rows.push({
      id: "new",
      label: t.newProvider,
      detail: canGuide ? t.guide.first : t.newProviderHint,
      pick: canGuide ? () => guide({ create: true }) : add,
    });

  return (
    <>
      <Line fg={color.muted}>
        {plain(
          [
            m.applyTo,
            target,
            scope.scope === "project"
              ? scope.projectDir
              : scope.scope === "loom"
                ? data.loaded?.name
                : "",
          ]
            .filter(Boolean)
            .join(" · "),
        )}
      </Line>
      <Line fg={color.muted}>
        {query
          ? plain(`/ ${query} · ${rows.length || t.noResults}`)
          : providers.length
            ? [t.providerKeys, canGuide && m.use, t.guide.advanced]
                .filter(Boolean)
                .join("   ")
            : t.noProviders}
      </Line>
      <List
        key={JSON.stringify([query, rows.map((row) => row.id)])}
        reserved={12}
        initial={Math.max(
          0,
          rows.findIndex((row) => row.id === focus),
        )}
        onFocus={(index) => {
          providerView.focus = rows[index]?.id ?? "";
        }}
        rows={rows}
        busy={busy}
        compact={compact}
        hints={[
          t.details,
          t.search,
          m.enabled,
          ...(canGuide ? [m.use] : []),
          t.settingsTabs,
          t.more,
        ]}
        onBack={query ? () => filter("") : back}
        shortcut={(key, index) => {
          if (tabKey(key)) toggle();
          if (key === "/") setDraft(query);
          if (key === ".") setPanel({ page: "help" });
          if (key === "n") add();
          if (key === "u") refresh();
          const info = filtered[index];
          if (!info) return;
          providerView.focus = `${info.type}/${info.instance}`;
          if (canGuide && key === "g") guide({ provider: info });
          if (key === "m") setPanel({ page: "models", info });
          if (key === "x") setPanel({ page: "delete", info });
          if (key === "a" && info.authMethod !== "none")
            setPanel({ page: "login", info });
        }}
      />
    </>
  );
}
