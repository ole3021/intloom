import { useState } from "react";
import {
  selectPurpose,
  type EffectiveModels,
  type EffortChoice,
  type EffortPlanEntry,
  type RunEffort,
} from "@intloom/kernel/protocol";
import { t } from "../ui/messages.ts";
import { List, type Option } from "../settings/controls.tsx";
import { color, Line } from "../ui/chrome.tsx";
import { plain } from "../session/model.ts";

function choiceName(choice?: EffortChoice) {
  switch (choice?.mode) {
    case "author":
      return t.useAuthor;
    case "service_default":
      return t.serviceDefault;
    case "fixed":
      return choice.value;
    default:
      return t.noOverride;
  }
}

export function adjustment(value?: RunEffort) {
  const steps = Object.keys(value?.steps ?? {}).length;
  return [
    (value?.all || !steps) && choiceName(value?.all),
    steps > 0 && `${t.stepOverrides} · ${steps}`,
  ]
    .filter(Boolean)
    .join("  ");
}

export function effortNote(entry: EffortPlanEntry) {
  if (entry.issue) return t.effortIssues[entry.issue];
  if (entry.warning) return t.effortIssues[entry.warning];
  if (entry.catalogStatus && entry.catalogStatus !== "synced")
    return t.catalogStatus[entry.catalogStatus];
}

export function forecast(
  entry: EffortPlanEntry,
  value = entry.effective.value,
) {
  if (entry.issue) return `! ${t.effortIssues[entry.issue]}`;
  const { effective, setting, choice } = entry;
  const origin = choice
    ? choice.source === "step"
      ? t.effortSources.override
      : t.effortSources.run
    : setting
      ? t.modelSource[setting.source]
      : effective.source !== "service_default"
        ? t.effortSources[effective.source]
        : undefined;
  return [
    value ?? t.serviceDefault,
    origin,
    choice?.mode === "author" && t.useAuthor,
  ]
    .filter(Boolean)
    .join(" · ");
}

function detail(entry: EffortPlanEntry, models?: EffectiveModels) {
  const { modelPurpose, suggestion, setting } = entry;
  const model = models?.[selectPurpose(modelPurpose, models)]?.model;
  return [
    modelPurpose,
    model &&
      ("id" in model
        ? model.id
        : `${model.type}/${model.instance}/${model.model}`),
    suggestion && `${t.effortSources[suggestion.source]} ${suggestion.value}`,
    setting &&
      `${t.modelSource[setting.source]} ${setting.value ?? t.serviceDefault}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function EffortEditor({
  value,
  plan,
  models,
  change,
  back,
  loading,
  error,
}: {
  value: RunEffort | undefined;
  plan: readonly EffortPlanEntry[];
  models?: EffectiveModels | undefined;
  change: (next: RunEffort | undefined) => void;
  back: () => void;
  loading: boolean;
  error?: string | undefined;
}) {
  const [editing, setEditing] = useState<number>();
  const [focus, setFocus] = useState(0);
  const byStep = plan.some((entry) => entry.step !== undefined);
  const entry = byStep
    ? editing
      ? plan[editing - 1]
      : undefined
    : plan.length === 1
      ? plan[0]
      : undefined;
  const step = entry?.step;
  const selected =
    step === undefined
      ? value?.all
      : value?.steps && Object.hasOwn(value.steps, step)
        ? value.steps[step]
        : undefined;
  function select(index: number) {
    setFocus(index);
    setEditing(index);
  }
  function setChoice(choice?: EffortChoice) {
    const steps = { ...value?.steps };
    let all = value?.all;
    if (step === undefined) all = choice;
    else if (choice) steps[step] = choice;
    else delete steps[step];
    const count = Object.keys(steps).length;
    change(
      all || count
        ? { ...(all && { all }), ...(count && { steps }) }
        : undefined,
    );
    if (byStep) setEditing(undefined);
    else back();
  }
  if (byStep && editing === undefined) {
    const rows: Option[] = [
      {
        label: `${t.allAgents}   ${choiceName(value?.all)}`,
        detail: t.effortPreview,
        pick: () => select(0),
      },
      ...plan.map((row, index) => ({
        label: `${row.step}   ${forecast(row)}`,
        detail: (!row.issue && effortNote(row)) || detail(row, models),
        pick: () => select(index + 1),
      })),
    ];
    if (value)
      rows.push({
        label: t.clearEffort,
        pick: () => {
          change(undefined);
          back();
        },
      });
    return (
      <>
        <Line fg={color.focus}>{t.runEffort}</Line>
        {(loading || error) && (
          <Line fg={error ? color.failed : color.muted}>
            {error ?? t.loading}
          </Line>
        )}
        <List
          rows={rows}
          hints={[t.choose, t.select]}
          onBack={back}
          initial={focus}
        />
      </>
    );
  }

  const choices: (EffortChoice | undefined)[] = [
    undefined,
    { mode: "author" },
    { mode: "service_default" },
  ];
  const targets = entry ? [entry] : plan;
  const levels =
    targets[0]?.choices?.filter((level) =>
      targets.every((row) => row.choices?.includes(level)),
    ) ?? [];
  for (const level of levels) choices.push({ mode: "fixed", value: level });
  const active = choices.findIndex(
    (choice) =>
      choice?.mode === selected?.mode &&
      (choice?.mode !== "fixed" ||
        (selected?.mode === "fixed" && selected.value === choice.value)),
  );
  const note = entry && effortNote(entry);
  return (
    <>
      <Line fg={color.focus}>
        {plain(
          [t.runEffort, step ?? (entry ? undefined : t.allAgents)]
            .filter(Boolean)
            .join(" · "),
        )}
      </Line>
      {entry ? (
        <>
          <Line>{forecast(entry)}</Line>
          <text fg={color.muted} wrapMode="char" maxHeight={2}>
            {plain(detail(entry, models))}
          </text>
        </>
      ) : (
        !byStep &&
        plan.map((row) => (
          <Line
            key={row.modelPurpose}
          >{`${row.modelPurpose}   ${forecast(row)}`}</Line>
        ))
      )}
      {(loading || error || note || !levels.length) && (
        <Line fg={error || entry?.issue ? color.failed : color.pending}>
          {error ?? (loading ? t.loading : (note ?? t.noCommonEffort))}
        </Line>
      )}
      <List
        compact
        initial={Math.max(0, active)}
        rows={choices.map((choice, index) => ({
          id: String(index),
          label: (index === active ? "[✓] " : "[ ] ") + choiceName(choice),
          detail:
            choice?.mode === "author"
              ? t.followAuthorHint
              : choice?.mode === "service_default"
                ? t.serviceHint
                : "",
          pick: () => setChoice(choice),
        }))}
        hints={[t.choose, t.select]}
        onBack={byStep ? () => setEditing(undefined) : back}
      />
    </>
  );
}
