import { useRef, useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import type { ProviderInfo } from "@intloom/kernel/protocol";
import { describeError } from "../../i18n/common.ts";
import type { WorkspaceApi } from "../../operations/workspace.ts";
import type { ModelTarget } from "../navigation.ts";
import { plain } from "../session/model.ts";
import { color, Footer, Line, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { Apply } from "./apply.tsx";
import { Connect, type ConnectionTarget } from "./connect.tsx";
import type { GuideStart } from "./controls.tsx";
import {
  editing,
  connectionFor,
  pendingConnection,
  purposes,
  readSettings,
  selectable,
  type SettingsData,
} from "./data.ts";
import { Picker, type PickerView, type Choice } from "./picker.tsx";

type Step =
  | { page: "connect"; initial?: ConnectionTarget }
  | { page: "models" }
  | { page: "apply"; choice: Choice }
  | {
      page: "check";
      result: ProviderInfo | string | undefined;
      error?: string;
    };

function missingPurposes(data: SettingsData) {
  return data.editGlobal
    ? []
    : purposes.filter(
        (key) =>
          data.required.has(key) &&
          (!data.effective[key] || data.effective[key]?.issue),
      );
}

function connect(info: ProviderInfo): Step {
  return {
    page: "connect",
    initial: { type: info.type, instance: info.instance, info },
  };
}

function entry(data: SettingsData, start: GuideStart): Step {
  if (start.create) return { page: "connect" };
  if (start.provider)
    return selectable(start.provider)
      ? { page: "models" }
      : connect(start.provider);
  const pending =
    !data.editGlobal &&
    data.loaded &&
    pendingConnection(data.loaded, data.providers);
  if (pending) return connect(pending);
  for (const key of data.required) {
    const binding = editing(data).effective[key];
    if (!binding?.issue || !("model" in binding.model)) continue;
    const ref = binding.model;
    const info = connectionFor(ref, data.providers);
    if (!info && data.catalog.providers[ref.type])
      return { page: "connect", initial: ref };
    if (info && !selectable(info)) return connect(info);
  }
  if (!data.providers.length) return { page: "connect" };
  const only = data.providers.length === 1 && data.providers[0];
  return only && !selectable(only) ? connect(only) : { page: "models" };
}

export function Guide({
  data: initial,
  api,
  target,
  start,
  close,
  settings,
}: {
  data: SettingsData;
  api: WorkspaceApi;
  target: ModelTarget | undefined;
  start: GuideStart;
  close: (message?: string) => void;
  settings: () => void;
}) {
  const [data, setData] = useState(initial);
  const [step, setStep] = useState(() => entry(initial, start));
  const [requested, setRequested] = useState(start.requested);
  const [notice, setNotice] = useState("");
  const view = useRef<PickerView>(
    start.provider ? { filter: start.provider } : {},
  );
  const { width } = useTerminalDimensions();
  const { providers, loaded, required } = data;
  const { effective, scope } = editing(data);
  const m = t.guide;

  // A connection, its credentials and each batch of bindings commit independently.
  // If reloading fails, retry only the read.
  async function check(result: ProviderInfo | string | undefined) {
    setStep({ page: "check", result });
    try {
      const next = await readSettings(
        api,
        target,
        data.editGlobal,
        data.scope.scope === "project" ? data.scope.projectDir : undefined,
      );
      const pending =
        !data.editGlobal &&
        next.loaded &&
        pendingConnection(next.loaded, next.providers);
      const remaining = missingPurposes(next);
      const saved = typeof result === "string";
      const repaired =
        !data.editGlobal &&
        loaded &&
        (loaded.missingPurposes.length || pendingConnection(loaded, providers));
      if ((saved || (result && repaired)) && !pending && !remaining.length)
        return close(saved ? result : m.restored);
      setData(next);

      if (!result) {
        if (!next.providers.length) return close();
        setStep({ page: "models" });
        return;
      }
      if (saved) setRequested(undefined);
      view.current =
        saved || next.providers.length === 1 ? {} : { filter: result };
      setNotice(saved ? result : m.ready);
      if (pending && !remaining.length) return setStep(connect(pending));
      if (!saved) {
        const current = next.providers.find(
          (p) => p.type === result.type && p.instance === result.instance,
        );
        if (
          current?.catalogSource === "manual" &&
          current.models.length === 1 &&
          current.models[0] &&
          selectable(current)
        )
          return setStep({
            page: "apply",
            choice: { provider: current, model: current.models[0] },
          });
      }
      setStep({ page: "models" });
    } catch (error) {
      setStep({ page: "check", result, error: describeError(error) });
    }
  }
  useSingleKey((key) => {
    if (step.page !== "check" || !step.error) return;
    if (key.name === "return") void check(step.result);
    if (key.name === "escape") close();
  });
  if (step.page === "check")
    return (
      <>
        <box flexGrow={1}>
          <text fg={step.error ? color.failed : color.muted}>
            {step.error ?? m.verify}
          </text>
        </box>
        <Footer
          hints={step.error ? [m.retry, t.back] : [t.loading]}
          navigationEnabled={false}
        />
      </>
    );
  const stage = step.page === "connect" ? 0 : step.page === "models" ? 1 : 2;
  const heading = m.steps
    .map((label, i) => (i === stage ? `[${label}]` : label))
    .join(" › ");
  const header = (
    <Line fg={color.focus}>
      {plain(
        [
          heading,
          width >= 68 &&
            (data.editGlobal
              ? t.modelSource.global
              : (loaded?.name ?? t.applyModels.targets[scope.scope])),
        ]
          .filter(Boolean)
          .join("  ·  "),
      )}
    </Line>
  );
  if (step.page === "connect")
    return (
      <>
        {header}
        {step.initial && !step.initial.info && (
          <Line fg={color.pending}>{m.createMissing}</Line>
        )}
        <Connect
          key={
            step.initial
              ? JSON.stringify([step.initial.type, step.initial.instance])
              : "create"
          }
          data={data}
          api={api}
          initial={step.initial}
          done={(info) => void check(info)}
          back={(refresh) => {
            setNotice("");
            if (refresh || providers.length) void check(undefined);
            else if (step.initial) setStep({ page: "connect" });
            else close();
          }}
        />
      </>
    );
  if (step.page === "apply")
    return (
      <>
        {header}
        <Apply
          data={data}
          api={api}
          choice={step.choice}
          requested={requested}
          back={() => setStep({ page: "models" })}
          reload={(message) => {
            setNotice(message);
            void check(undefined);
          }}
          done={(message) => void check(message)}
        />
      </>
    );
  const preferred = [...(requested ? [requested] : []), ...required]
    .map((key) => effective[key]?.model)
    .find((ref) => ref && "type" in ref);
  const missing = missingPurposes(data);
  return (
    <>
      {header}
      {notice && <Line fg={color.focus}>{notice}</Line>}
      {missing.length > 0 && (
        <Line
          fg={color.pending}
        >{`${m.remaining} · ${missing.map((key) => t.purposes[key]).join(" / ")}`}</Line>
      )}
      <Picker
        data={data}
        current={preferred}
        view={view.current}
        pick={(choice) => setStep({ page: "apply", choice })}
        back={() => close()}
        connect={(info) => setStep(info ? connect(info) : { page: "connect" })}
        repair={() => {
          if (!preferred || !("type" in preferred)) return;
          const info = connectionFor(preferred, providers);
          setStep(
            info ? connect(info) : { page: "connect", initial: preferred },
          );
        }}
        settings={settings}
      />
    </>
  );
}
