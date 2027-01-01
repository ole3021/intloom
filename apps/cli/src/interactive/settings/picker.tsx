import type {
  Model,
  ModelRef,
  ModelSelection,
  ProviderInfo,
} from "@intloom/kernel/protocol";
import { useTerminalDimensions } from "@opentui/react";
import { useState } from "react";
import { plain } from "../session/model.ts";
import { color, Line } from "../ui/chrome.tsx";
import { SearchResults } from "./search.tsx";
import { t } from "../ui/messages.ts";
import { List, type Option } from "./controls.tsx";
import { ProviderDetails } from "./provider-details.tsx";
import {
  catalogStatus,
  connectionLabel,
  connectionFor,
  matches,
  providerName,
  selectable,
  type SettingsData,
} from "./data.ts";

export interface Choice {
  provider: ProviderInfo;
  model: Model;
}
type Instance = Pick<ModelRef, "type" | "instance">;
export interface PickerView {
  query?: string;
  filter?: Instance;
  focus?: string;
}

function same(a: Instance, b: Instance) {
  return a.type === b.type && a.instance === b.instance;
}

function status(info: ProviderInfo) {
  if (info.status === "required" || info.status === "unavailable")
    return t.authState[info.status];
  if (info.catalogStatus === "stale") return t.connect.cached;
  if (
    info.catalogSource === "account" &&
    (info.catalogStatus !== "synced" || !info.candidates.length)
  )
    return catalogStatus(info) ?? t.guide.sync;
  if (!info.models.length) return t.noModels;
  return info.catalogSource === "account"
    ? t.catalogStatus.synced
    : info.catalogSource === "shared"
      ? t.guide.shared
      : t.picker.manual;
}

export function Picker({
  data: { catalog, providers },
  current,
  view,
  pick,
  back,
  connect,
  repair,
  batch,
  settings,
  title,
}: {
  data: SettingsData;
  current?: ModelSelection | undefined;
  view: PickerView;
  pick: (choice: Choice) => void;
  back: () => void;
  connect: (info?: ProviderInfo) => void;
  repair?: () => void;
  batch?: () => void;
  settings?: () => void;
  title?: string;
}) {
  const { height } = useTerminalDimensions();
  const [filtering, setFiltering] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [help, setHelp] = useState<string>();
  const [filter, setFilter] = useState(view.filter);
  const [query, setQuery] = useState(view.query ?? "");
  const searching = draft !== undefined;
  const template = (info: ProviderInfo) =>
    catalog.providers[info.type]?.name ?? info.type;
  function selectFilter(info?: ProviderInfo) {
    if (info) view.filter = { type: info.type, instance: info.instance };
    else delete view.filter;
    delete view.focus;
    setFilter(view.filter);
    setFiltering(false);
  }
  function search(text: string) {
    delete view.focus;
    view.query = text;
    setQuery(view.query);
    setDraft(undefined);
  }
  if (help)
    return (
      <ProviderDetails
        title={plain(title ?? t.management.details)}
        description={help}
        close={() => setHelp(undefined)}
      />
    );
  if (filtering) {
    const rows: Option[] = [
      { label: t.picker.all, pick: () => selectFilter() },
    ];
    for (const info of providers) {
      const ready = selectable(info);
      rows.push({
        id: JSON.stringify([info.type, info.instance]),
        label: `${providerName(info)} · ${template(info)}`,
        detail: [ready && t.guide.count(info.models.length), status(info)]
          .filter(Boolean)
          .join(" · "),
        pick: () => {
          if (ready) selectFilter(info);
          else connect(info);
        },
      });
    }
    rows.push({
      label: t.newProvider,
      detail: t.newProviderHint,
      pick: () => connect(),
    });
    if (settings)
      rows.push({
        label: t.settings,
        detail: t.manageProviders,
        pick: settings,
      });
    return (
      <>
        <Line fg={color.focus}>{t.picker.all}</Line>
        <List
          key="connections"
          rows={rows}
          initial={
            filter ? 1 + providers.findIndex((info) => same(info, filter)) : 0
          }
          compact={height < 20}
          onBack={() => setFiltering(false)}
          hints={[t.choose, `m ${t.enabledModels}`, t.select]}
          shortcut={(key, index) => {
            const info = providers[index - 1];
            if (key === "m" && info) connect(info);
          }}
        />
      </>
    );
  }

  const ref = current && "type" in current ? current : undefined;
  const active = connectionFor(ref, providers);
  const available = providers.filter(
    (p) => selectable(p) && (!filter || same(p, filter)),
  );
  const source = available.length === 1 && available[0];
  const names = new Map<string, string | null>();
  for (const provider of available) {
    for (const model of provider.models) {
      const name = model.name ?? model.id;
      const prior = names.get(name);
      names.set(
        name,
        prior !== undefined && prior !== model.id ? null : model.id,
      );
    }
  }
  const options: (Option & { score: number; model: Model })[] = [];
  for (const provider of available) {
    const connection = connectionLabel(provider, providers);
    const type = template(provider);
    for (const model of provider.models) {
      if (
        !matches(
          draft ?? query,
          provider.config.name ?? t.defaultInstance,
          provider.instance,
          type,
          provider.type,
          model.id,
          model.name,
        )
      )
        continue;
      const sameId = ref?.model === model.id;
      const score = (sameId ? 0 : 2) + (provider === active ? 0 : 1);
      const id = JSON.stringify([provider.type, provider.instance, model.id]);
      const name = model.name ?? model.id;
      const label = [
        sameId && (provider === active ? t.picker.current : t.picker.same),
        names.get(name) === null && name !== model.id
          ? `${name} (${model.id})`
          : name,
        !source && connection,
        !source && type,
      ]
        .filter(Boolean)
        .join("  ");
      const detail = [
        !source && provider.type,
        !source && provider.instance,
        model.id,
        !source && status(provider),
        model.parameters?.reasoningEffort?.choices?.join(" / "),
      ]
        .filter(Boolean)
        .join(" · ");
      options.push({
        id,
        score,
        model,
        label,
        detail,
        pick() {
          view.focus = id;
          pick({ provider, model });
        },
      });
    }
  }
  options.sort((a, b) => a.score - b.score);
  const count = options.length;
  const summary = count
    ? t.guide.count(count)
    : query || searching
      ? t.noResults
      : t.noModels;
  if (searching)
    return (
      <SearchResults
        label={t.modelSearch}
        summary={summary}
        rows={options}
        value={draft}
        onInput={setDraft}
        onSubmit={search}
        back={() => setDraft(undefined)}
      />
    );
  const rows: (Option & { model?: Model })[] = options;
  if (!query) {
    if (
      ref &&
      repair &&
      (!filter || same(filter, ref)) &&
      (!active ||
        !selectable(active) ||
        !active.models.some((m) => m.id === ref.model))
    ) {
      rows.unshift({
        label: `${t.picker.repair} · ${active ? providerName(active) : ref.instance} · ${ref.model}`,
        detail: active
          ? selectable(active)
            ? t.unavailable
            : status(active)
          : t.guide.createMissing,
        pick: repair,
      });
    }
    if (!count) {
      for (const info of providers) {
        if ((filter && !same(info, filter)) || (repair && info === active))
          continue;
        rows.push({
          id: JSON.stringify([info.type, info.instance]),
          label: `${status(info)} · ${providerName(info)}`,
          detail: template(info),
          pick: () => connect(info),
        });
      }
      rows.push({
        label: t.newProvider,
        detail: t.newProviderHint,
        pick: () => connect(),
      });
    }
  }
  const hints = [
    ...(rows.length ? [t.choose] : []),
    t.search,
    t.picker.filter,
    t.new,
    ...(batch ? [t.management.batch] : []),
  ];
  return (
    <>
      {title && <Line fg={color.focus}>{plain(title)}</Line>}
      {source && (
        <Line fg={color.muted}>
          {plain(`${providerName(source)} · ${template(source)}`)}
        </Line>
      )}
      <Line fg={color.muted}>
        {plain(
          [
            summary,
            query && `/${query}`,
            source ? status(source) : t.picker.all,
          ]
            .filter(Boolean)
            .join(" · "),
        )}
      </Line>
      <List
        key={JSON.stringify([query, filter?.type, filter?.instance])}
        compact
        rows={rows}
        reserved={12}
        initial={Math.max(
          0,
          rows.findIndex((row) => !!view.focus && row.id === view.focus),
        )}
        onFocus={(index) => {
          const id = rows[index]?.id;
          if (id) view.focus = id;
          else delete view.focus;
        }}
        onBack={() => (query ? search("") : filter ? selectFilter() : back())}
        hints={[...hints, t.more]}
        shortcut={(key, index) => {
          if (key === ".") {
            const row = rows[index];
            const info = row?.model;
            const labels = t.picker;
            setHelp(
              [
                source && providerName(source),
                source && template(source),
                row?.label,
                row?.detail,
                ...(info
                  ? (
                      ["json", "tools", "toolsWithJson", "reasoning"] as const
                    ).map((key) => {
                      const supported = info.capabilities?.[key];
                      return `${labels.capabilities[key]}  ${supported === undefined ? labels.unknown : supported ? labels.supported : labels.unsupported}`;
                    })
                  : []),
                ...hints,
                t.back,
              ]
                .filter(
                  (value): value is string =>
                    typeof value === "string" && !!value,
                )
                .map(plain)
                .join("\n"),
            );
          }
          if (key === "/") setDraft(query);
          if (key === "c") setFiltering(true);
          if (key === "n") connect();
          if (key === "g") batch?.();
        }}
      />
    </>
  );
}
