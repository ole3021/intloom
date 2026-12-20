import { isDeepStrictEqual } from "node:util";
import type { ModelPurpose, ModelSelection } from "@intloom/kernel/protocol";
import { useTerminalDimensions } from "@opentui/react";
import { useState } from "react";
import { plain, move } from "../session/model.ts";
import { color, Line, Footer, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { tabKey, type Section } from "./controls.tsx";
import {
  catalogStatus,
  connectionFor,
  connectionLabel,
  describeModel,
  editing,
  modelAddress,
  purposes,
  purposeSteps,
  type SettingsData,
} from "./data.ts";

const m = t.management;

export function problem(
  data: SettingsData,
  model: ModelSelection | undefined,
  issue?: string,
) {
  if (!model || !("type" in model)) return issue;
  const provider = connectionFor(model, data.providers);
  if (!provider) return issue ?? t.notFound;
  if (provider.status === "required" || provider.status === "unavailable")
    return t.authState[provider.status];
  if (
    provider.catalogSource === "account" &&
    provider.catalogStatus !== "synced"
  )
    return catalogStatus(provider) ?? t.guide.sync;
  return issue;
}

export function Overview({
  section,
  choose,
  changeScope,
  clear,
  effort,
}: {
  section: Section;
  choose: (key: ModelPurpose) => void;
  changeScope: () => void;
  clear: (key: ModelPurpose) => void;
  effort: (key: ModelPurpose) => void;
}) {
  const { data, canGuide, guide, toggle, back, refresh, focusPurpose, busy } =
    section;
  const { effective, saved, scope } = editing(data);
  const { providers, required } = data;
  const { width, height } = useTerminalDimensions();
  const [help, setHelp] = useState(false);
  const first = canGuide && !providers.length;
  const defaultFocus =
    purposes.find(
      (p) =>
        required.has(p) &&
        (!effective[p] ||
          problem(data, effective[p]?.model, effective[p]?.issue)),
    ) ??
    purposes.find((p) => required.has(p)) ??
    "default";
  const [add, setAdd] = useState(first && !section.purpose);
  const key = section.purpose ?? defaultFocus;
  const adding = first && add;
  const local = data.scope.scope !== "global";
  const selected = effective[key];
  const model = selected?.model;
  const active = data.effective[key];
  const canChange = selected?.source !== "host" && !adding;
  const canClear = canChange && saved[key] !== undefined;
  const canAdjust = canChange && !!model && "type" in model;
  const action = first
    ? t.guide.first
    : data.loaded?.missingModels.length
      ? t.guide.fill
      : t.guide.batch;
  const layer = t.applyModels.targets[scope.scope];
  const context =
    data.scope.scope === "project"
      ? data.scope.projectDir
      : data.scope.scope === "loom"
        ? data.scope.loom.directory
        : "";
  const keys = [
    ...(canChange ? [m.switch] : adding ? [t.choose] : []),
    ...(canClear ? [scope.scope === "global" ? m.clear : m.inherit] : []),
    ...(canAdjust ? [m.effort] : []),
    ...(local ? [m.scopeKey] : []),
    ...(canGuide ? [m.batch] : []),
    t.settingsTabs,
    t.refresh,
  ];
  const steps = purposeSteps(data.loaded, key);
  const info: [string, string][] = [];
  if (local)
    info.push(
      [t.modelSource.global, describeModel(data.global[key], providers)],
      [
        t.applyModels.targets[data.scope.scope],
        data.saved[key] ? describeModel(data.saved[key], providers) : m.unset,
      ],
    );
  info.push([m.actual, describeModel(active?.model, providers)]);
  if (steps.length) info.push([m.steps, steps.join(" · ")]);
  const hints = [
    selected?.source === "host"
      ? m.locked
      : problem(data, model, selected?.issue),
    data.editGlobal && data.saved[key] ? m.kept : "",
    local &&
    data.saved[key] &&
    isDeepStrictEqual(data.saved[key], data.global[key])
      ? m.same
      : "",
  ].filter((v): v is string => !!v);
  const heading = [layer, data.loaded?.name, context, m.future]
    .filter(Boolean)
    .join(" · ");
  useSingleKey((event) => {
    if (busy) return;
    const name = event.name;
    if (help) {
      if (name === "escape" || event.sequence === ".") setHelp(false);
      return;
    }
    const delta = move(name, 3);
    if (delta) {
      const i = Math.min(
        purposes.length - 1,
        Math.max(first ? -1 : 0, (adding ? -1 : purposes.indexOf(key)) + delta),
      );
      setAdd(i < 0);
      const next = purposes[i];
      if (next) focusPurpose(next);
    } else if (name === "escape") back();
    else if (tabKey(name)) toggle();
    else if (name === "u") refresh();
    else if (event.sequence === ".") setHelp(true);
    else if (name === "v" && local) {
      focusPurpose(key);
      changeScope();
    } else if (name === "g" && canGuide) guide({});
    else if (name === "return" && adding) guide({});
    else if (canChange) {
      if (name === "return") choose(key);
      if (name === "r" && canClear) clear(key);
      if (name === "e" && canAdjust) effort(key);
    }
  });
  if (help)
    return (
      <>
        <scrollbox flexGrow={1} focused scrollX={false}>
          <text wrapMode="char">
            {[
              heading,
              t.purposes[key],
              ...info.map((pair) => pair.join("   ")),
              modelAddress(model),
              ...hints,
              ...keys,
            ]
              .map(plain)
              .join("\n")}
          </text>
        </scrollbox>
        <Footer hints={[t.back]} />
      </>
    );
  const small = height < 19;
  const split = width < 62 && height >= 17;
  return (
    <>
      <Line fg={color.muted}>{plain(heading)}</Line>
      {first ? (
        <Line fg={adding ? color.focus : color.ink}>
          {(adding ? "› " : "  ") + action}
        </Line>
      ) : (
        !small &&
        canGuide && (
          <Line
            fg={color.muted}
          >{`g ${action}   ${data.loaded ? m.required : ""}`}</Line>
        )
      )}
      {[...required].map((k) => {
        const binding = data.effective[k];
        return binding && !purposes.some((p) => p === k) ? (
          <Line key={k} fg={color.pending}>
            {plain(
              [
                t.legacyModel,
                k,
                binding.issue ?? describeModel(binding.model, providers),
              ].join(" · "),
            )}
          </Line>
        ) : null;
      })}
      {purposes.map((p) => {
        const binding = effective[p];
        const ref = binding?.model;
        const provider = connectionFor(ref, providers);
        const who =
          ref && "type" in ref
            ? provider
              ? connectionLabel(provider, providers)
              : ref.instance
            : "";
        const title =
          ref && "type" in ref
            ? (provider?.models.find((model) => model.id === ref.model)?.name ??
              ref.model)
            : ref?.id;
        const needed = required.has(p);
        const source = !binding
          ? ""
          : binding.source === "host"
            ? m.locked
            : scope.scope === "global"
              ? t.modelSource.global
              : binding.source === "global"
                ? m.inherited
                : m.override;
        const focused = !adding && p === key;
        const status = problem(data, ref, binding?.issue);
        const caption = t.purposes[p] + (needed ? " *" : "");
        const head =
          (focused ? "› " : "  ") +
          caption.padEnd(width >= 62 ? 12 : caption.length + 1) +
          (status ? "! " : "");
        const row = [
          title ?? (needed ? t.required : t.notSet),
          who,
          source,
        ].filter((v): v is string => !!v);
        return (
          <box
            key={p}
            flexShrink={0}
            backgroundColor={focused ? color.surface : color.canvas}
          >
            <Line
              fg={focused ? color.focus : status ? color.pending : color.ink}
            >
              {plain(head + (split ? row[0] : row.join("   ")))}
            </Line>
            {split && (
              <Line fg={color.muted}>
                {plain(`  ${row.slice(1).join(" · ")}`)}
              </Line>
            )}
          </box>
        );
      })}
      <box
        flexGrow={1}
        minHeight={0}
        overflow="hidden"
        marginTop={small ? 0 : 1}
      >
        {!adding && (
          <>
            {hints.map((value) => (
              <Line key={value} fg={color.pending}>
                {plain(value)}
              </Line>
            ))}
            {info.map(([label, value]) => (
              <Line key={label}>
                <span fg={color.muted}>{`${label}   `}</span>
                {plain(value)}
              </Line>
            ))}
            <Line fg={color.muted}>{plain(modelAddress(model))}</Line>
          </>
        )}
      </box>
      <Footer
        hints={busy ? [t.busy] : [...keys, t.more, t.back]}
        navigationEnabled={!busy}
      />
    </>
  );
}
