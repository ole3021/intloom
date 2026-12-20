import { join } from "node:path";
import { useRef, useState } from "react";
import type {
  ModelPurpose,
  ModelRef,
  SettingsScope,
} from "@intloom/kernel/protocol";
import { useTerminalDimensions } from "@opentui/react";
import { describeError } from "../../i18n/common.ts";
import type { WorkspaceApi } from "../../operations/workspace.ts";
import { plain } from "../session/model.ts";
import { color, Line } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { applyModel, assignments } from "./assignment.ts";
import { Confirm, List, type Option } from "./controls.tsx";
import {
  modelName,
  connectionUnchanged,
  editing,
  describeModel,
  pendingProvider,
  providerName,
  purposes,
  purposeSteps,
  type SettingsData,
} from "./data.ts";
import type { Choice } from "./picker.tsx";

export function Apply({
  data,
  api,
  choice,
  requested,
  back,
  reload,
  done,
}: {
  data: SettingsData;
  api: WorkspaceApi;
  choice: Choice;
  requested: ModelPurpose | undefined;
  back: () => void;
  reload: (message: string) => void;
  done: (notice: string) => void;
}) {
  const m = t.applyModels;
  const { provider, model } = choice;
  const ref: ModelRef = {
    type: provider.type,
    instance: provider.instance,
    model: model.id,
  };
  const origin = editing(data);
  const [scope, setScope] = useState<SettingsScope>(origin.scope);
  const [effective, setEffective] = useState(origin.effective);
  const [confirm, setConfirm] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { width, height } = useTerminalDimensions();
  const visible = purposes.filter(
    (key) =>
      origin.scope.scope === "global" ||
      !data.loaded ||
      data.required.has(key) ||
      key === requested,
  );
  const options = assignments(visible, effective, scope, ref, requested).map(
    (row) => ({
      ...row,
      pending: pendingProvider(row.current?.model, data.providers),
    }),
  );
  const [selected, setSelected] = useState(() =>
    options.filter((row) => row.checked).map((row) => row.purpose),
  );
  const target = m.targets[scope.scope];
  const project =
    scope.scope === "project" && join(scope.projectDir, "intloom.json");
  const replace = selected.some((key) => effective[key]);
  const shadowed = (purpose: ModelPurpose) =>
    data.editGlobal && data.saved[purpose];
  const review = !!(project || replace || selected.some(shadowed));
  const more =
    !data.editGlobal &&
    options.some(
      ({ purpose, current, pending }) =>
        data.required.has(purpose) &&
        !selected.includes(purpose) &&
        (!current || current.issue || pending),
    );

  async function save() {
    if (!selected.length || lock.current) return;
    if (review && !confirm) {
      setConfirm(true);
      return;
    }
    lock.current = true;
    setBusy(true);
    setFailure("");
    try {
      if (!(await connectionUnchanged(api, provider, model.id))) {
        return reload(t.management.different);
      }
      const result = await applyModel(
        api,
        origin.scope,
        scope,
        effective,
        selected,
        ref,
        data.editGlobal
          ? { scope: data.scope, effective: data.effective }
          : undefined,
      );
      if (result.status === "changed") return reload(m.changed);
      if (result.status === "unknown") return reload(t.management.verify);
      if (result.status === "saved") {
        done(
          m.saved(
            selected.map((key) => t.purposes[key]).join(m.separator),
            target,
          ),
        );
      } else {
        setEffective(result.effective);
        setSelected([]);
        setFailure(describeError(result.error));
      }
    } catch (error) {
      setFailure(describeError(error));
    } finally {
      setConfirm(false);
      lock.current = false;
      setBusy(false);
    }
  }

  if (confirm) {
    const question = [
      `${m.confirm} · ${target}`,
      ...(project ? [project, m.project] : []),
      ...(scope.scope === "loom"
        ? [`${scope.loom.name} · ${scope.loom.directory}`]
        : []),
      ...(scope.scope === "global" ? [m.shared] : []),
      `${ref.type} / ${ref.instance} / ${ref.model} · ${t.automatic}`,
      provider.baseUrl ?? "",
      ...selected.map((key) => {
        const old = effective[key];
        const previous = old?.model;
        const address =
          previous && "model" in previous
            ? `${previous.type} / ${previous.instance} / `
            : "";
        const from = old
          ? `${t.modelSource[old.source]} · ${address}${modelName(old.model, [])}`
          : t.notSet;
        const retained = shadowed(key);
        return (
          `${t.purposes[key]}   ${from} → ${model.name ?? ref.model} · ${t.automatic}` +
          (retained
            ? " · " +
              t.management.kept +
              " · " +
              describeModel(retained, data.providers)
            : "")
        );
      }),
    ]
      .map(plain)
      .join("\n");
    return (
      <Confirm
        question={question}
        busy={busy}
        accept={() => void save()}
        back={() => setConfirm(false)}
      />
    );
  }

  const rows: Option[] = options.map(
    ({ purpose, current, same, blocked, pending }) => {
      const checked = selected.includes(purpose);
      const status = current
        ? [
            t.modelSource[current.source],
            describeModel(current.model, data.providers),
          ]
        : [t.notSet];
      return {
        id: purpose,
        label: [
          same || blocked ? " — " : checked ? "[✓]" : "[ ]",
          t.purposes[purpose],
          ...status,
        ].join("  "),
        detail: [
          current?.source !== "host" && blocked
            ? m.blocked
            : same
              ? m.current
              : current && !checked
                ? m.keep
                : "",
          pending ? t.authState[pending.status] : current?.issue,
          ...(shadowed(purpose)
            ? [t.management.kept]
            : purposeSteps(data.loaded, purpose, effective)),
        ]
          .filter(Boolean)
          .join(" · "),
        pick() {
          if (same || blocked) return;
          setFailure("");
          setSelected(
            checked
              ? selected.filter((key) => key !== purpose)
              : [...selected, purpose],
          );
        },
      };
    },
  );
  if (origin.scope.scope !== "global") {
    rows.push({
      label: `${m.scope}   ${target}`,
      detail: scope.scope === "global" ? m.shared : m.switch,
      pick() {
        setFailure("");
        setScope(scope.scope === "global" ? data.scope : { scope: "global" });
        setSelected(selected.filter((key) => !effective[key]));
      },
    });
  }

  const first = options.findIndex(
    (row) => row.checked || row.current?.issue || row.pending,
  );
  const compact = width < 74;
  const action = compact
    ? m.short(selected.length)
    : m.action(selected.length, more, review);
  return (
    <>
      <Line fg={color.focus}>{plain(m.title(model.name ?? model.id))}</Line>
      <Line fg={color.muted}>{plain(`${target} · ${t.automatic}`)}</Line>
      <Line fg={color.muted}>
        {plain(
          `${data.catalog.providers[provider.type]?.name ?? provider.type} · ${providerName(provider)}`,
        )}
      </Line>
      {!failure && !selected.length && (
        <Line fg={color.pending}>{m.unchanged}</Line>
      )}
      {failure && (
        <text fg={color.failed} wrapMode="char" maxHeight={2}>
          {plain(failure)}
        </text>
      )}
      <List
        rows={rows}
        busy={busy}
        initial={Math.max(0, first)}
        compact={height < 21 || width < 54}
        hints={[...(selected.length ? [action] : []), t.toggleModel, t.select]}
        onBack={back}
        shortcut={(key) => {
          if (key === "s") void save();
        }}
      />
    </>
  );
}
