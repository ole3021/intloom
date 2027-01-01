import { useState } from "react";
import type {
  ProviderCatalog,
  ProviderInfo,
  ProviderConfig,
} from "@intloom/kernel/protocol";
import { selectProviderModels } from "../../operations/provider.ts";
import { color, Line } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { Confirm, List, TextEdit, type Option } from "./controls.tsx";
import { plain } from "../session/model.ts";
import {
  catalogStatus,
  matches,
  providerName,
  type SettingsData,
} from "./data.ts";
import { impact, references, referenceSummary } from "./references.ts";
import { SearchResults } from "./search.tsx";
import { ProviderDetails } from "./provider-details.tsx";

const m = t.providerManagement;

type Template = ProviderCatalog["providers"][string];
const fields = [
  "baseUrl",
  "authMethod",
  "protocol",
  "organizationId",
  "projectId",
] as const;
type Field = (typeof fields)[number];
type Input = Field | "instance" | "name";

function display(value: string) {
  if (
    value === "api_key" ||
    value === "none" ||
    value === "chatgpt_oauth" ||
    value === "responses" ||
    value === "chat_completions"
  )
    return t.fieldChoices[value];
  return value;
}

export function Connection({
  data,
  template,
  info,
  save,
  back,
  busy,
  guide,
}: {
  data?: SettingsData;
  template: Template;
  info: ProviderInfo | undefined;
  save: (instance: string, config: ProviderConfig) => void;
  back: () => void;
  busy: boolean;
  guide?: { instance?: string; additional: boolean };
}) {
  const [config, setConfig] = useState<ProviderConfig>(info?.config ?? {});
  const [id, setId] = useState(info?.instance ?? guide?.instance ?? "");
  const [firstModel, setFirstModel] = useState("");
  const [editing, setEditing] = useState<Input | "model">();
  const [expanded, setExpanded] = useState(false);
  const [focus, setFocus] = useState(0);
  const [error, setError] = useState("");
  const [review, setReview] = useState("");
  const rules = template.fields;
  const keys = fields.filter((key) => rules[key]);
  const manual = guide && template.catalog.source === "manual";
  if (Object.keys(rules).length !== keys.length)
    return (
      <List
        rows={[{ label: t.updateRequired, pick: back }]}
        onBack={back}
        hints={[t.choose]}
      />
    );

  function submit() {
    const missing = keys.find((key) => rules[key]?.required && !config[key]);
    if (missing) {
      if (rules[missing]?.advanced) setExpanded(true);
      setError(`${t.required} · ${t.fields[missing]}`);
      return;
    }
    if (manual && !firstModel) {
      setError(`${t.required} · ${t.modelId}`);
      return;
    }
    if (info) {
      const changed = keys.flatMap((key) => {
        const fallback = rules[key]?.fixed ?? rules[key]?.default;
        const from = info.config[key] ?? fallback;
        const to = config[key] ?? fallback;
        if (from === to) return [];
        return [
          `${t.fields[key]} · ${display(from ?? t.notSet)} → ${plain(display(to ?? t.notSet))}`,
        ];
      });
      if (changed.length) {
        setReview(
          [
            providerName(info),
            ...changed,
            m.target,
            impact(data, references(data, info)),
          ].join("\n"),
        );
        return;
      }
    }
    save(id, manual ? selectProviderModels(config, [firstModel]) : config);
  }
  if (review)
    return (
      <Confirm
        question={review}
        busy={busy}
        back={() => setReview("")}
        accept={() => save(id, config)}
      />
    );
  if (editing === "model")
    return (
      <TextEdit
        label={t.modelId}
        initial={firstModel}
        placeholder={t.required}
        submit={(value) => {
          setFirstModel(value);
          setError("");
          setEditing(undefined);
        }}
        back={() => setEditing(undefined)}
      />
    );
  if (editing) {
    const key = editing;
    const rule = rules[key];
    const value = key === "instance" ? id : config[key];
    function apply(next: string) {
      if (key === "instance") setId(next);
      else {
        const updated = { ...config };
        if (next) Object.assign(updated, { [key]: next });
        else delete updated[key];
        setConfig(updated);
      }
      setError("");
      setEditing(undefined);
    }
    if (rule?.choices) {
      const choices = rule.choices.map((item) => ({
        label: display(item),
        detail: item === rule.default ? t.templateDefault : item,
        pick: () => apply(item),
      }));
      if (!rule.required)
        choices.push({
          label: t.resetField,
          detail: display(rule.default ?? t.notSet),
          pick: () => apply(""),
        });
      return (
        <>
          <Line fg={color.focus}>{t.fields[key]}</Line>
          <List
            rows={choices}
            initial={Math.max(
              0,
              rule.choices.indexOf(value ?? rule.default ?? ""),
            )}
            onBack={() => setEditing(undefined)}
            hints={[t.choose, t.select]}
          />
        </>
      );
    }
    return (
      <TextEdit
        label={t.fields[key]}
        initial={value ?? ""}
        placeholder={
          key === "instance"
            ? t.autoId
            : key === "name"
              ? t.defaultInstance
              : rule?.type === "url"
                ? t.urlHint
                : rule?.required
                  ? t.required
                  : t.optional
        }
        submit={apply}
        back={() => setEditing(undefined)}
      />
    );
  }

  const rows: Option[] = [];
  function add(key: Input, fallback: string) {
    const index = rows.length;
    const value = key === "instance" ? id : config[key];
    const rule = rules[key];
    rows.push({
      label: `${t.fields[key]}${rule?.required ? " *" : ""}  ${value ? (rule?.choices ? display(value) : value) : fallback}`,
      detail:
        rule?.type === "url" ? t.urlHint : key === "instance" ? t.autoId : "",
      pick() {
        setFocus(index);
        setEditing(key);
      },
    });
  }
  if (!guide) {
    add("name", t.defaultInstance);
    if (!info) add("instance", t.autoId);
  }
  const editable = keys.filter((key) => !rules[key]?.fixed);
  const advanced = editable.filter((key) => rules[key]?.advanced);
  function field(key: Field) {
    const rule = rules[key];
    add(
      key,
      rule?.default
        ? `${display(rule.default)} · ${t.templateDefault}`
        : rule?.required
          ? t.required
          : t.optional,
    );
  }
  if (editable.includes("baseUrl") && !rules.baseUrl?.advanced)
    field("baseUrl");
  if (manual) {
    const index = rows.length;
    rows.push({
      label: `${t.modelId} *  ${firstModel || t.required}`,
      pick() {
        setFocus(index);
        setEditing("model");
      },
    });
  }
  for (const key of editable)
    if (key !== "baseUrl" && !rules[key]?.advanced) field(key);
  const simple = guide && !guide.additional && !manual;
  if (guide && !simple) add("name", t.defaultInstance);
  const customId = guide && !guide.instance;
  if (advanced.length || customId || simple) {
    const index = rows.length;
    const summary = customId
      ? `${t.fields.instance} ${id || t.connect.assigned}`
      : advanced.filter((key) => config[key] !== undefined).length;
    rows.push({
      label: `${expanded ? "−" : "+"} ${t.advanced}${simple && !id && !config.name ? "" : ` · ${summary}`}`,
      detail: advanced.map((key) => t.fields[key]).join(" · "),
      pick() {
        setFocus(index);
        setExpanded(!expanded);
      },
    });
    if (expanded) {
      if (simple) add("name", t.defaultInstance);
      if (customId) add("instance", t.autoId);
      for (const key of advanced) field(key);
    }
  }
  if (!guide) rows.push({ label: t.save, pick: submit });
  const auth =
    config.authMethod ?? rules.authMethod?.fixed ?? rules.authMethod?.default;
  const action = auth === "none" ? t.connect.save : t.connect.authorize;
  const fixed = keys.flatMap((key) => {
    if (simple && key !== "baseUrl") return [];
    const value = rules[key]?.fixed;
    return value ? [display(value)] : [];
  });
  return (
    <>
      <Line fg={color.focus}>
        {[template.name, info?.instance ?? guide?.instance]
          .filter(Boolean)
          .join(" · ")}
      </Line>
      {fixed.length > 0 && (
        <text fg={color.muted} wrapMode="char">
          {fixed.join(" · ")}
        </text>
      )}
      {guide?.additional && <Line fg={color.muted}>{t.connect.nameHint}</Line>}
      {guide && auth !== "none" && (
        <text fg={color.muted} wrapMode="word">
          {auth === "chatgpt_oauth" ? t.connect.browser : t.connect.key}
        </text>
      )}
      {error && <Line fg={color.failed}>{error}</Line>}
      <List
        compact
        rows={rows}
        initial={focus}
        busy={busy}
        shortcut={(key) => {
          if (key === (guide ? "y" : "s")) submit();
        }}
        onBack={back}
        hints={guide ? [action, t.edit] : [t.edit, t.saveShortcut]}
      />
    </>
  );
}

export function EnabledModels({
  data,
  info,
  template,
  save,
  back,
  busy,
  requireModel = false,
}: {
  data?: SettingsData;
  info: ProviderInfo;
  template: Template;
  save: (config: ProviderConfig) => void;
  back: () => void;
  busy: boolean;
  requireModel?: boolean;
}) {
  const { config, candidates, catalogSource: source } = info;
  const { models, modelHints } = config;
  const { allowManualIds } = template.catalog;
  const [ids, setIds] = useState(
    () => new Set(models ? Object.keys(models) : candidates.map((m) => m.id)),
  );
  const [follow, setFollow] = useState(!models && source !== "manual");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [filter, setFilter] = useState(0);
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState("");
  const [review, setReview] = useState<{
    question: string;
    config: ProviderConfig;
  }>();
  const [details, setDetails] = useState("");
  const [custom, setCustom] = useState<string[]>(() =>
    Object.keys(models ?? {}),
  );
  const refs = references(data, info);
  const readonly = source === "account" && info.catalogStatus !== "synced";
  const available = new Map(candidates.map((model) => [model.id, model]));
  const enabled = new Map(info.models.map((model) => [model.id, model]));
  const count = allowManualIds
    ? ids.size
    : Array.from(ids).filter((id) => available.has(id)).length;
  const canSave = !readonly && (!requireModel || count > 0);
  function submit() {
    if (!canSave) return;
    const next =
      follow && !models
        ? config
        : selectProviderModels(config, follow ? "follow" : ids);
    const previous = models ?? modelHints ?? {};
    const removed = Object.keys(previous).filter(
      (id) =>
        Object.keys(previous[id] ?? {}).length &&
        !next.models?.[id] &&
        !next.modelHints?.[id],
    );
    const disabled = new Set(
      (models ? Object.keys(models) : Array.from(available.keys())).filter(
        (id) => !ids.has(id),
      ),
    );
    const affected = refs.filter((r) => disabled.has(r.id));
    const subset = !follow && !models && source !== "manual";
    const empty = !count && disabled.size > 0;
    if (
      subset ||
      empty ||
      removed.length ||
      affected.length ||
      (source === "manual" && disabled.size)
    ) {
      setReview({
        question: [
          providerName(info),
          subset && m.subset,
          empty && m.empty,
          disabled.size &&
            `${m.disabled} · ${[...disabled].join(t.applyModels.separator)}`,
          removed.length &&
            `${m.discarded} · ${removed.join(t.applyModels.separator)}`,
          disabled.size && m.unchanged,
          impact(data, affected),
        ]
          .filter(Boolean)
          .join("\n"),
        config: next,
      });
      return;
    }
    save(next);
  }
  if (review)
    return (
      <Confirm
        question={review.question}
        busy={busy}
        back={() => setReview(undefined)}
        accept={() => save(review.config)}
      />
    );
  if (details)
    return (
      <ProviderDetails
        title={providerName(info)}
        description={details}
        close={() => setDetails("")}
      />
    );
  if (adding)
    return (
      <TextEdit
        label={t.modelId}
        placeholder={t.modelId}
        submit={(id) => {
          if (!id) return;
          setCustom([...custom, id]);
          setIds(new Set(ids).add(id));
          setFollow(false);
          setFocus(id);
          setQuery("");
          setFilter(0);
          setAdding(false);
        }}
        back={() => setAdding(false)}
      />
    );
  const rows: Option[] = [];
  const filterNames = [t.all, t.enabledModels, m.referenced];
  if (source !== "manual" && !filter && !query && draft === undefined) {
    rows.push({
      label: `[${follow ? "✓" : " "}] ${t.followCatalog}`,
      detail: t.followHint,
      pick() {
        if (readonly) return;
        if (!follow) setIds(new Set(available.keys()));
        setFollow(!follow);
      },
    });
  }
  const showIds = new Set([
    ...available.keys(),
    ...custom,
    ...refs.map((r) => r.id),
  ]);
  for (const id of showIds) {
    const checked = ids.has(id);
    const unavailable = !allowManualIds && !available.has(id);
    const model = enabled.get(id) ?? available.get(id);
    const edits = models?.[id] ?? modelHints?.[id];
    const name = edits?.name ?? model?.name;
    const used = refs.filter((r) => r.id === id);
    if (
      (filter === 1 && !checked) ||
      (filter === 2 && !used.length) ||
      !matches(draft ?? query, id, name)
    )
      continue;
    const window =
      model?.limits?.contextWindowTokens ?? edits?.limits?.contextWindowTokens;
    const effort =
      model?.parameters?.reasoningEffort?.choices ??
      edits?.parameters?.reasoningEffort?.choices;
    const summary = referenceSummary(used);
    rows.push({
      id,
      label: `[${checked ? "✓" : " "}] ${name ?? id}${unavailable ? ` · ${t.unavailable}` : ""}${summary ? ` · ${summary}` : ""}`,
      detail: [id, window && `${m.window} ${window}`, effort?.join(" / ")]
        .filter(Boolean)
        .join(" · "),
      pick() {
        if (readonly || (unavailable && !checked)) return;
        const next = new Set(ids);
        if (checked) next.delete(id);
        else next.add(id);
        setIds(next);
        setFollow(false);
      },
    });
  }
  if (draft !== undefined)
    return (
      <SearchResults
        label={t.modelSearch}
        value={draft}
        summary={rows.length ? t.guide.count(rows.length) : t.noResults}
        rows={rows}
        onInput={setDraft}
        onSubmit={(value) => {
          setQuery(value);
          setDraft(undefined);
        }}
        back={() => setDraft(undefined)}
      />
    );
  if (!filter && !query) {
    if (allowManualIds)
      rows.push({ label: t.addModel, pick: () => setAdding(true) });
    if (canSave) rows.push({ label: t.save, pick: submit });
  }
  const hints = [
    ...(readonly ? [] : [t.toggleModel, ...(canSave ? [t.saveShortcut] : [])]),
    t.search,
    m.filter,
    ...(allowManualIds ? [t.new] : []),
  ];
  return (
    <>
      <Line
        fg={color.focus}
      >{`${providerName(info)} · ${follow ? t.followCatalog : t.selectedOnly} · ${readonly ? "—" : count}`}</Line>
      {!canSave && (
        <Line fg={color.pending}>
          {readonly ? m.readonly : t.connect.enable}
        </Line>
      )}
      {info.catalogStatus && (
        <Line fg={info.catalogError ? color.pending : color.muted}>
          {catalogStatus(info)}
        </Line>
      )}
      {info.catalogError && <Line fg={color.pending}>{info.catalogError}</Line>}
      {(filter > 0 || query) && (
        <Line fg={color.muted}>
          {plain(
            [
              filterNames[filter],
              query && `/ ${query}`,
              rows.length || t.noResults,
            ]
              .filter(Boolean)
              .join(" · "),
          )}
        </Line>
      )}
      <List
        key={JSON.stringify([query, filter])}
        rows={rows}
        compact
        initial={Math.max(
          0,
          rows.findIndex((row) => row.id === focus),
        )}
        onFocus={(index) => setFocus(rows[index]?.id ?? "")}
        reserved={15}
        busy={busy}
        hints={[...hints, t.more]}
        onBack={() => {
          if (query) setQuery("");
          else if (filter) setFilter(0);
          else back();
        }}
        shortcut={(key, index) => {
          if (key === "n" && allowManualIds) setAdding(true);
          if (key === "s") submit();
          if (key === "/") setDraft(query);
          if (key === "f") setFilter((filter + 1) % filterNames.length);
          if (key === ".") {
            const selected = rows[index];
            setDetails(
              [
                selected?.label,
                selected?.detail,
                selected?.id &&
                  impact(
                    data,
                    refs.filter((r) => r.id === selected.id),
                  ),
                ...hints,
              ]
                .filter(Boolean)
                .join("\n"),
            );
          }
        }}
      />
    </>
  );
}
