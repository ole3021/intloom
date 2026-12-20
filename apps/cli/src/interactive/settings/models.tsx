import { join } from "node:path";
import { useState } from "react";
import type { ModelRef, ProviderInfo } from "@intloom/kernel/protocol";
import { plain } from "../session/model.ts";
import { color, Line } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { Confirm, List, type Section } from "./controls.tsx";
import { Connect, type ConnectionTarget } from "./connect.tsx";
import { changeModel } from "./assignment.ts";
import {
  connectionUnchanged,
  connectionFor,
  describeModel,
  editing,
  modelAddress,
  purposeSteps,
  selectable,
} from "./data.ts";
import { Overview, problem } from "./overview.tsx";
import { Picker, type PickerView } from "./picker.tsx";

const m = t.management;
type Panel =
  | { page: "scope" }
  | { page: "picker" }
  | { page: "connect"; initial?: ConnectionTarget }
  | { page: "confirm"; next: ModelRef | null; from: "picker" | "home" }
  | {
      page: "effort";
      ref: ModelRef;
      previous?: Extract<Panel, { page: "confirm" }>;
    };

export function Models(section: Section) {
  const { api, data, guide, perform, busy, focusPurpose, editScope, refresh } =
    section;
  const { providers } = data;
  const { scope, effective } = editing(data);
  const [view] = useState<PickerView>({});
  const [panel, open] = useState<Panel>();
  const key = section.purpose ?? "default";
  const current = effective[key]?.model;
  const ref = current && "type" in current ? current : undefined;
  const layer = t.applyModels.targets[scope.scope];
  const title = `${layer} · ${t.purposes[key]}`;
  const home = () => open(undefined);
  const picker = () => open({ page: "picker" });
  const describe = (value: typeof current) => describeModel(value, providers);
  const connect = (info?: ProviderInfo) =>
    open({
      page: "connect",
      ...(info && {
        initial: { type: info.type, instance: info.instance, info },
      }),
    });
  if (!panel)
    return (
      <Overview
        section={section}
        choose={(p) => {
          focusPurpose(p);
          delete view.filter;
          delete view.query;
          delete view.focus;
          picker();
        }}
        clear={(p) => {
          focusPurpose(p);
          open({ page: "confirm", next: null, from: "home" });
        }}
        effort={(p) => {
          const model = effective[p]?.model;
          if (!model || !("type" in model)) return;
          focusPurpose(p);
          open({ page: "effort", ref: model });
        }}
        changeScope={() => open({ page: "scope" })}
      />
    );
  if (panel.page === "scope")
    return (
      <>
        <Line fg={color.focus}>{`${m.scope} · ${t.purposes[key]}`}</Line>
        <List
          initial={data.editGlobal ? 0 : 1}
          rows={[true, false].map((global) => ({
            label:
              t.applyModels.targets[global ? "global" : data.scope.scope] +
              "   " +
              describe(
                (global ? data.globalEffective : data.effective)[key]?.model,
              ),
            detail: global
              ? t.applyModels.shared
              : data.scope.scope === "project"
                ? data.scope.projectDir
                : data.scope.scope === "loom"
                  ? data.scope.loom.directory
                  : "",
            pick() {
              editScope(global);
              home();
            },
          }))}
          hints={[t.choose]}
          onBack={home}
        />
      </>
    );
  if (panel.page === "connect") {
    const initial = panel.initial;
    return (
      <>
        {initial && !initial.info && (
          <Line fg={color.pending}>
            {`${t.guide.createMissing} · ${initial.instance}`}
          </Line>
        )}
        <Connect
          data={data}
          api={api}
          initial={initial}
          back={() => {
            refresh();
            picker();
          }}
          done={(info) => {
            view.filter = { type: info.type, instance: info.instance };
            delete view.query;
            delete view.focus;
            refresh();
            if (
              ref &&
              info.type === ref.type &&
              info.instance === ref.instance &&
              info.models.some((x) => x.id === ref.model)
            )
              home();
            else picker();
          }}
        />
      </>
    );
  }
  if (panel.page === "picker")
    return (
      <Picker
        data={data}
        view={view}
        current={current}
        title={title}
        pick={({ provider, model }) => {
          const next = {
            type: provider.type,
            instance: provider.instance,
            model: model.id,
          };
          if (
            ref &&
            ref.type === next.type &&
            ref.instance === next.instance &&
            ref.model === next.model
          ) {
            home();
            return;
          }
          open({ page: "confirm", next, from: "picker" });
        }}
        back={home}
        connect={connect}
        settings={section.toggle}
        repair={() => {
          if (!ref) return;
          const info = connectionFor(ref, providers);
          if (info) connect(info);
          else
            open({
              page: "connect",
              initial: { type: ref.type, instance: ref.instance },
            });
        }}
        batch={() => guide({ requested: key })}
      />
    );
  if (panel.page === "effort") {
    const { ref, previous } = panel;
    const provider = connectionFor(ref, providers);
    const model = provider?.models.find((value) => value.id === ref.model);
    if (!provider || !selectable(provider) || !model)
      return (
        <List
          rows={[{ label: m.unavailable, pick: picker }]}
          hints={[t.choose]}
          onBack={home}
        />
      );
    const levels = [
      undefined,
      null,
      ...(model.capabilities?.reasoning === false
        ? []
        : (model.parameters?.reasoningEffort?.choices ?? [])),
    ];
    return (
      <>
        <Line fg={color.focus}>{`${title} · ${t.effort}`}</Line>
        <Line fg={color.muted}>{describe(ref)}</Line>
        <List
          initial={Math.max(0, levels.indexOf(ref.options?.reasoningEffort))}
          compact
          rows={levels.map((level) => ({
            label:
              level === undefined
                ? t.automatic
                : level === null
                  ? t.modelDefault
                  : level,
            detail:
              level === undefined
                ? t.autoHint
                : level === null
                  ? t.serviceHint
                  : model.id,
            pick() {
              if (!previous && level === ref.options?.reasoningEffort) {
                home();
                return;
              }
              const { type, instance, model } = ref;
              const next = {
                type,
                instance,
                model,
                ...(level !== undefined && {
                  options: { reasoningEffort: level },
                }),
              };
              open({ page: "confirm", next, from: previous?.from ?? "home" });
            },
          }))}
          onBack={() => open(previous)}
          hints={[t.choose, t.select]}
        />
      </>
    );
  }
  const { next, from } = panel;
  const reset = scope.scope === "global" ? t.removeModel : t.restore;
  const after =
    next ??
    (scope.scope === "global" ? undefined : data.globalEffective[key]?.model);
  const provider = connectionFor(after, providers);
  const retained = data.editGlobal && data.saved[key];
  const warning = problem(
    data,
    after,
    next ? undefined : data.globalEffective[key]?.issue,
  );
  const steps = purposeSteps(data.loaded, key);
  const question = [
    `${next ? t.applyModels.confirm : reset} · ${title}`,
    ...(scope.scope === "project"
      ? [join(scope.projectDir, "intloom.json"), t.applyModels.project]
      : scope.scope === "loom"
        ? [`${scope.loom.name} · ${scope.loom.directory}`]
        : [t.applyModels.shared]),
    `${m.before}   ${describe(current)}`,
    modelAddress(current),
    `${m.after}   ${describe(after)}`,
    modelAddress(after),
    provider?.baseUrl,
    retained && `${m.kept} · ${describe(retained)}`,
    !retained && steps.length > 0 && `${m.steps} · ${steps.join(" · ")}`,
    next && scope.scope !== "global" && !data.saved[key] && m.pin,
    ref &&
      after &&
      "type" in after &&
      (ref.type !== after.type || ref.instance !== after.instance) &&
      m.account,
    !after && m.missing,
    warning,
  ]
    .filter((v): v is string => typeof v === "string" && !!v)
    .map(plain)
    .join("\n");
  return (
    <Confirm
      question={question}
      busy={busy}
      edit={
        next
          ? () => open({ page: "effort", ref: next, previous: panel })
          : undefined
      }
      back={from === "picker" ? picker : home}
      accept={() =>
        perform(async () => {
          if (
            provider &&
            !(await connectionUnchanged(api, provider, next?.model))
          ) {
            home();
            return m.different;
          }
          const result = await changeModel(
            api,
            scope,
            key,
            next,
            effective,
            data.editGlobal
              ? { scope: data.scope, effective: data.effective }
              : !next && scope.scope !== "global"
                ? {
                    scope: { scope: "global" },
                    effective: data.globalEffective,
                  }
                : undefined,
          );
          home();
          if (result === "changed") return t.applyModels.changed;
          if (result === "unknown") return m.verify;
          if (result === "unchanged") return m.unchanged;
          return `${t.saved} · ${title}`;
        })
      }
    />
  );
}
