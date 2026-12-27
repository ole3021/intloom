import { stripVTControlCharacters } from "node:util";
import { useRef, useState } from "react";
import type { TextareaRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import { InputError } from "../../input.ts";
import { visibleFields } from "../../operations/fields.ts";
import { hasEntry, loomTitle } from "../../operations/entries.ts";
import {
  SubmissionUnknownError,
  type RunRequest,
} from "../../operations/workspace.ts";
import { color, Footer, Line, Menu, useSingleKey } from "../ui/chrome.tsx";
import {
  DraftInputError,
  inputError,
  paths,
  requestFor,
  type Draft,
} from "./inputs.ts";
import { t } from "../ui/messages.ts";
import { move, plain, slot } from "../session/model.ts";
import type { Navigation } from "../navigation.ts";
import { pickLocalPaths } from "./path-picker.ts";
import { adjustment, effortNote, EffortEditor, forecast } from "./effort.tsx";
import {
  providerName,
  purposes,
  purposeSteps,
  useModelStatus,
} from "../settings/data.ts";

interface Control {
  id: string;
  required?: boolean;
  label: string;
  hint: string;
  choices?: string[];
  enumLabels?: Map<string, string>;
  placeholder?: string;
  single?: boolean;
  path?: "file" | "directory";
  multiline?: boolean;
}
function displayValue(control: Control, value: string | undefined) {
  if (value === undefined) return;
  if (control.choices?.length)
    return control.enumLabels?.get(value) ?? (value || '""');
  return value || undefined;
}

export function Setup({ nav, draft }: { nav: Navigation; draft: Draft }) {
  const { source } = draft;
  const [adjusting, setAdjusting] = useState(false);
  const [effort, setEffort] = useState(draft.reasoningEffort);
  const models = useModelStatus(draft.loaded, nav.api, {
    reasoningEffort: effort,
  });
  const loaded =
    models.loaded && hasEntry(models.loaded) ? models.loaded : draft.loaded;
  const [branch, setBranch] = useState(draft.branch);
  const [values, setValues] = useState(draft.values);
  const [error, setError] = useState(draft.error);
  const [start, setStart] = useState(false);
  const [reviewed, setReviewed] = useState<RunRequest>();
  const [discard, setDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const editor = useRef<TextareaRenderable>(null);
  const { width, height } = useTerminalDimensions();
  const groups = visibleFields(loaded);
  const fields = groups[branch];
  const controls: Control[] = fields
    ? fields.map((field) => ({
        id: `${branch}.${field.key}`,
        required: field.required,
        label: (field.label ?? field.key) + (field.required ? " *" : ""),
        ...(field.placeholder && { placeholder: field.placeholder }),
        ...(field.enumLabels && {
          enumLabels: new Map(Object.entries(field.enumLabels)),
        }),
        hint:
          field.description ||
          t.fieldHints[field.choices.length ? "boolean" : field.kind],
        choices: field.kind === "boolean" ? ["true", "false"] : field.choices,
        ...(field.kind === "file" || field.kind === "folder"
          ? {
              single: field.paths?.max === 1,
              path:
                field.kind === "file"
                  ? ("file" as const)
                  : ("directory" as const),
            }
          : {}),
        multiline: !!field.multiline || field.kind === "json",
      }))
    : [
        {
          id: "json",
          required: true,
          label: loaded.input.display?.label ?? t.json,
          hint: loaded.input.display?.description ?? t.jsonHint,
          multiline: true,
        },
      ];
  const inputCount = controls.length;
  if (loaded.workDir.source !== "project")
    controls.push({
      id: "workDir",
      required: loaded.workDir.source === "required",
      label: t.workDir + (loaded.workDir.source === "required" ? " *" : ""),
      hint: "path" in loaded.workDir ? loaded.workDir.path : t.defaultDir,
      path: "directory",
      single: true,
    });
  if (loaded.entryKind !== "agent")
    controls.push(
      { id: "files", label: t.attachFiles, hint: t.attachHint, path: "file" },
      {
        id: "folders",
        label: t.attachDirs,
        hint: t.attachHint,
        path: "directory",
      },
    );
  controls.push({ id: "env", label: t.env, hint: t.envHint });
  const plan = loaded.effortPlan ?? [];
  const missing = new Set(loaded.missingPurposes);
  const missingRows = Array.from(missing, (key) => {
    const purpose = purposes.find((item) => item === key);
    return {
      label: purpose ? t.purposes[purpose] : key,
      steps: purposeSteps(loaded, key),
    };
  });
  const needsSetup = missing.size > 0 || !!models.pending;
  const warning =
    !models.loading && !models.error && !needsSetup
      ? (plan.find((row) => row.issue) ?? plan.find((row) => effortNote(row)))
      : undefined;
  const single = plan.length === 1 ? plan[0] : undefined;
  if (plan.length)
    controls.push({
      id: "effort",
      label: t.runEffort,
      hint: models.loading
        ? t.loading
        : single
          ? forecast(single)
          : adjustment(effort),
    });
  const required = controls.filter((control) => control.required);
  const [index, setIndex] = useState(() => {
    const saved = controls.findIndex(({ id }) => draft.cursor === id);
    return saved >= 0
      ? saved
      : Math.max(
          0,
          controls.findIndex((control) => control.required),
        );
  });
  const [editing, setEditing] = useState(
    () =>
      !source &&
      !nav.drafts.has(draft.id) &&
      !needsSetup &&
      groups.length <= 1 &&
      !!controls[index]?.required &&
      !controls[index].path,
  );
  const notices: string[] = [];
  if (models.pending)
    notices.push(
      `${t.authState[models.pending.status]} · ${providerName(models.pending)}`,
    );
  if (missing.size && !models.loading && !models.error) {
    if (
      !editing &&
      height >= 24 &&
      missingRows.some((row) => row.steps.length)
    ) {
      notices.push(
        missing.size > 1
          ? `${t.missingPurposes} · ${t.preflight.shared}`
          : t.missingPurposes,
        ...missingRows.map(
          ({ label, steps }) => `  ${label}   ${steps.join(" · ")}`,
        ),
      );
    } else {
      notices.push(
        `${t.missingPurposes} · ${missingRows.map((row) => row.label).join(" / ")}`,
      );
      if (missing.size > 1 && height >= 18) notices.push(t.preflight.shared);
    }
  }
  const selected = controls[index] ?? controls[0];
  const advanced = index >= inputCount;
  const section = selected?.required
    ? `${t.required} ${required.indexOf(selected) + 1}/${required.length}`
    : advanced
      ? t.runOptions
      : t.inputs;
  const next = required.find(
    (item) => item !== selected && !values.has(item.id),
  );
  function select(at: number) {
    const item = controls[at];
    if (!item) return;
    draft.cursor = item.id;
    setIndex(at);
  }
  const value = selected ? (values.get(selected.id) ?? "") : "";
  const multi = selected?.multiline || (selected?.path && !selected.single);
  const compact = height < 20;
  const singleLine = editing && !multi && !selected?.choices?.length;
  const panelHeight = Math.min(
    singleLine && !compact ? 16 : 28,
    Math.max(7, height - (compact ? 3 : 6)),
  );
  const showOptions = advanced || !compact;
  const count = showOptions ? controls.length : inputCount;
  const page = Math.max(
    1,
    panelHeight -
      (compact ? 3 : 6) -
      (inputCount ? 1 : 0) -
      (source ? 1 : 0) -
      (loaded.workDir.source === "project" ? 1 : 0) -
      notices.length -
      (warning ? 2 : 0) -
      (error || models.error ? 3 : 0),
  );
  const offset = slot(index, count, page);
  function update(next: string | undefined) {
    if (!selected) return;
    const map = new Map(values);
    if (next === undefined || (!next && !selected.choices?.length))
      map.delete(selected.id);
    else map.set(selected.id, next);
    setValues(map);
    draft.values = map;
    draft.cursor = selected.id;
    nav.drafts.set(draft.id, draft);
    if (!draft.unknown) {
      draft.error = "";
      setError("");
    }
  }
  async function browse() {
    if (!selected?.path || busy) return;
    setBusy(true);
    const multiple = !selected.single;
    const result = await pickLocalPaths({
      kind: selected.path,
      multiple,
      title: selected.label,
    });
    setBusy(false);
    if (result.status === "selected")
      update(
        [...(multiple && value ? [value] : []), ...result.paths].join("\n"),
      );
    if ("message" in result) {
      setError(result.message);
      setEditing(true);
    }
  }
  function correct(id: string, message: string) {
    const at = controls.findIndex((control) => control.id === id);
    select(at);
    setEditing(true);
    setStart(false);
    setError(message);
  }
  function finish(review: boolean) {
    if (draft.unknown || (review && primary.run && primary.run !== launch)) {
      setEditing(false);
      setReviewed(undefined);
      setStart(review);
      return;
    }
    try {
      const request = requestFor({ ...draft, loaded });
      setReviewed(review ? request : undefined);
      setEditing(false);
      setStart(review);
      setError("");
    } catch (cause) {
      if (!(cause instanceof DraftInputError)) throw cause;
      if (!review && next && cause.control === next.id) {
        select(controls.indexOf(next));
        setEditing(!next.path);
        setError("");
      } else correct(cause.control, cause.message);
    }
  }
  async function launch() {
    if (lock.current || !reviewed) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await nav.api.startRun(loaded, reviewed);
      nav.drafts.delete(draft.id);
      nav.started(result.runId);
    } catch (cause) {
      const message =
        cause instanceof SubmissionUnknownError
          ? cause.describe(t.unknown)
          : inputError(cause);
      draft.error = message;
      draft.unknown = cause instanceof SubmissionUnknownError;
      nav.drafts.set(draft.id, draft);
      if (cause instanceof InputError) correct("env", message);
      else {
        setError(message);
        setStart(false);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function openModels() {
    setStart(false);
    if (!draft.unknown) setError("");
    models.invalidate();
    nav.models({
      loom: loaded.loom,
      entryId: loaded.entryId,
      reasoningEffort: effort,
      ...(needsSetup && { guide: true }),
    });
  }
  function adjust() {
    setStart(false);
    setAdjusting(true);
  }
  function primaryAction() {
    if (draft.unknown) return { label: t.review, run: () => nav.go("runs") };
    if (models.error)
      return { label: t.preflight.retry, run: models.invalidate };
    if (models.loading) return { label: t.loading };
    if (needsSetup)
      return {
        label:
          models.pending?.status === "required"
            ? t.preflight.authorize
            : t.preflight.configure,
        run: openModels,
      };
    if (warning?.issue) return { label: t.preflight.adjust, run: adjust };
    return { label: t.launch, run: launch };
  }
  const primary = primaryAction();
  const tabAction =
    primary.run === launch ? t.tabReview : `Tab ${primary.label}`;
  useSingleKey((key) => {
    if (busy || adjusting) return;
    const name = key.name;
    if (discard) {
      if (name === "y") {
        nav.drafts.delete(draft.id);
        nav.back();
      }
      if (["return", "escape", "n"].includes(name)) setDiscard(false);
      return;
    }
    if (name === "escape") {
      if (editing) {
        setEditing(false);
        setError(draft.error);
      } else if (start) setStart(false);
      else nav.back();
      return;
    }
    if (name === "tab" || (!editing && ["[", "]"].includes(name))) {
      key.preventDefault();
      if (start) setStart(false);
      else finish(true);
      return;
    }
    if (editing) return;
    if (
      plan.length &&
      (name === "f" ||
        (!start && selected?.id === "effort" && name === "return"))
    ) {
      adjust();
      return;
    }
    if (name === "m" && loaded.requiredPurposes.length) {
      openModels();
      return;
    }
    if (name === "x" && nav.drafts.has(draft.id)) {
      setDiscard(true);
      return;
    }
    if (start) {
      if (name === "return" && primary.run) {
        setStart(false);
        void primary.run();
      }
      return;
    }
    const offset = move(name, page);
    if (offset)
      select(Math.max(0, Math.min(controls.length - 1, index + offset)));
    if (groups.length && (name === "left" || name === "right")) {
      const next =
        (branch + (name === "right" ? 1 : groups.length)) % (groups.length + 1);
      draft.branch = next;
      setBranch(next);
      delete draft.cursor;
      setIndex(
        Math.max(0, groups[next]?.findIndex((field) => field.required) ?? 0),
      );
      if (!draft.unknown) setError("");
    }
    if (name === "return") setEditing(true);
    if (name === "backspace" || name === "delete") {
      if (selected?.id === "effort") changeEffort(undefined);
      else update(undefined);
    }
    if (name === "p") void browse();
  });
  function changeEffort(next: Draft["reasoningEffort"]) {
    draft.reasoningEffort = next;
    setEffort(next);
    if (!draft.unknown) {
      draft.error = "";
      setError("");
    }
    nav.drafts.set(draft.id, draft);
  }
  if (adjusting)
    return (
      <EffortEditor
        value={effort}
        plan={plan}
        models={loaded.effectiveModels}
        loading={models.loading}
        error={models.error}
        change={changeEffort}
        back={() => setAdjusting(false)}
      />
    );
  const focus = editing && !busy;
  const hints = busy
    ? [t.busy]
    : discard
      ? [t.noKey, t.yesKey]
      : start
        ? [
            primary.run ? `Enter ${primary.label}` : t.loading,
            reviewed ? t.editInputs : t.back,
            ...(reviewed ? [t.scroll] : []),
          ]
        : editing
          ? [
              selected?.choices?.length
                ? t.choose
                : multi
                  ? t.newline
                  : next
                    ? t.nextField
                    : t.doneField,
              tabAction,
              ...(selected?.path && multi ? [t.onePerLine] : []),
            ]
          : [
              ...(needsSetup ? [t.modelsKey] : []),
              ...(selected?.path ? [t.browse] : []),
              t.edit,
              tabAction,
              ...(plan.length ? [t.effortKey] : []),
              ...(!needsSetup && loaded.requiredPurposes.length
                ? [t.modelsKey]
                : []),
              ...(groups.length ? [t.switch] : []),
              t.clear,
              t.keep,
            ];
  return (
    <>
      <box
        flexGrow={1}
        justifyContent="center"
        alignItems="center"
        minHeight={0}
      >
        <box
          width={Math.min(88, width - (width >= 72 ? 6 : 2))}
          height={panelHeight}
          border={compact ? [] : true}
          borderColor={color.rule}
          borderStyle="rounded"
          paddingX={1}
          overflow="hidden"
        >
          <Line fg={color.focus}>
            {`${start && reviewed ? `${t.reviewInputs}  ·  ` : ""}${plain(loomTitle(loaded))}  ${loaded.loom.version}`}
          </Line>
          {source && <Line fg={color.muted}>{`${t.rerun}  ${source}`}</Line>}
          {notices.map((notice, index) => (
            <Line fg={index === 0 ? color.pending : color.muted} key={notice}>
              {plain(notice)}
            </Line>
          ))}
          {warning && (
            <text
              fg={warning.issue ? color.failed : color.pending}
              wrapMode="char"
              maxHeight={2}
            >
              {plain(
                [
                  warning.issue || warning.warning ? t.effortKey : undefined,
                  warning.step,
                  effortNote(warning),
                  warning.catalogStatus &&
                    warning.catalogStatus !== "synced" &&
                    t.preflight.checkAtStart,
                ]
                  .filter(Boolean)
                  .join(" · "),
              )}
            </text>
          )}
          {loaded.workDir.source === "project" && (
            <Line fg={color.muted}>
              {`${t.project}  ${loaded.workDir.path}`}
            </Line>
          )}
          {start && reviewed ? (
            <scrollbox focused flexGrow={1} minHeight={1} scrollX={false}>
              {Array.from(new Set(loaded.requiredPurposes), (purpose) => {
                const model = loaded.effectiveModels?.[purpose]?.model;
                if (!model) return null;
                const description =
                  "id" in model
                    ? model.id
                    : `${model.instance} / ${model.model}`;
                return (
                  <text
                    key={purpose}
                    fg={color.muted}
                    wrapMode="char"
                  >{`${t.purposes[purpose]}  ${description}`}</text>
                );
              })}
              {controls.map((control) => {
                const value = values.get(control.id);
                let display = displayValue(control, value);
                if (control.id === "workDir")
                  display = reviewed.workDir ?? control.hint;
                else if (control.id === "effort") display = control.hint;
                else if (control.id === "env")
                  display = reviewed.envNames.join(", ");
                else if (control.path && value)
                  display = paths(value).join("\n");
                if (!display) return null;
                return (
                  <text key={control.id} wrapMode="char" fg={color.ink}>
                    <span fg={color.muted}>{control.label} </span>
                    {stripVTControlCharacters(display)}
                  </text>
                );
              })}
            </scrollbox>
          ) : editing && selected ? (
            <box key={selected.id} flexGrow={1} minHeight={1} overflow="hidden">
              <Line fg={color.focus}>{`› ${selected.label}   ${section}`}</Line>
              <text
                fg={color.muted}
                wrapMode="char"
                maxHeight={compact ? 1 : 3}
              >
                {selected.hint}
              </text>
              {selected.choices?.length ? (
                <Menu
                  descriptions={false}
                  selectedIndex={
                    values.has(selected.id)
                      ? selected.choices.indexOf(value)
                      : 0
                  }
                  items={selected.choices.map((item) => ({
                    name:
                      (item === values.get(selected.id) ? "[✓] " : "[ ] ") +
                      displayValue(selected, item),
                    description: "",
                    value: item,
                  }))}
                  onPick={(item) => {
                    update(item);
                    finish(false);
                  }}
                />
              ) : multi ? (
                <textarea
                  ref={editor}
                  initialValue={value}
                  focused={focus}
                  flexGrow={1}
                  minHeight={1}
                  placeholder={
                    selected.path ? t.onePerLine : (selected.placeholder ?? "")
                  }
                  textColor={color.ink}
                  focusedTextColor={color.ink}
                  cursorColor={color.focus}
                  backgroundColor={color.surface}
                  focusedBackgroundColor={color.surface}
                  wrapMode="word"
                  onContentChange={() => {
                    if (editor.current) update(editor.current.plainText);
                  }}
                />
              ) : (
                <input
                  value={value}
                  placeholder={selected.placeholder ?? ""}
                  focused={focus}
                  textColor={color.ink}
                  focusedTextColor={color.ink}
                  cursorColor={color.focus}
                  focusedBackgroundColor={color.surface}
                  onInput={update}
                  onSubmit={() => finish(false)}
                />
              )}
              {next && !multi && (
                <Line fg={color.muted}>{`${t.upNext}  ${next.label}`}</Line>
              )}
            </box>
          ) : (
            <box flexGrow={1} minHeight={1} overflow="hidden">
              <Line fg={color.muted}>
                {(groups.length
                  ? `← ${branch + 1}/${groups.length + 1} →   `
                  : "") +
                  (fields
                    ? fields
                        .map((item) => item.label ?? item.key)
                        .join(" + ") || t.noInput
                    : t.json)}
              </Line>
              {controls
                .slice(offset, Math.min(count, offset + page))
                .map((control, i) => {
                  const active = !start && control === selected;
                  const display = displayValue(control, values.get(control.id));
                  return (
                    <box key={control.id} flexShrink={0}>
                      {i + offset === inputCount && inputCount > 0 && (
                        <Line fg={color.muted}>{`─ ${t.runOptions}`}</Line>
                      )}
                      <box
                        height={1}
                        flexShrink={0}
                        flexDirection="row"
                        backgroundColor={active ? color.surface : color.canvas}
                      >
                        <text
                          fg={active ? color.focus : color.ink}
                          width="40%"
                          wrapMode="none"
                          truncate
                        >
                          {(active ? "› " : "  ") + control.label}
                        </text>
                        <text
                          fg={display ? color.ink : color.muted}
                          flexGrow={1}
                          wrapMode="none"
                          truncate
                        >
                          {plain(display ?? control.hint)}
                        </text>
                      </box>
                    </box>
                  );
                })}
              {!showOptions && (
                <Line fg={color.muted}>{`↓ ${t.runOptions}`}</Line>
              )}
            </box>
          )}
          {(error || models.error) && (
            <text fg={color.failed} wrapMode="char" maxHeight={3}>
              {error || models.error}
            </text>
          )}
          <box
            flexShrink={0}
            height={compact ? 1 : 2}
            border={compact ? [] : ["top"]}
            borderColor={color.rule}
            flexDirection="row"
            justifyContent="space-between"
          >
            <text
              fg={discard ? color.pending : color.muted}
              height={1}
              flexShrink={1}
              wrapMode="none"
              truncate
            >
              {discard
                ? t.discard
                : start
                  ? reviewed
                    ? t.editInputs
                    : t.back
                  : editing
                    ? t.backToFields
                    : nav.drafts.has(draft.id)
                      ? `${t.keep}   ${t.drop}`
                      : t.back}
            </text>
            {!discard && (
              <Line fg={start ? color.focus : color.ink}>
                {`${start ? "› " : ""}▶ ${primary.label}`}
              </Line>
            )}
          </box>
        </box>
      </box>
      <Footer hints={hints} navigationEnabled={!editing && !busy && !discard} />
    </>
  );
}
