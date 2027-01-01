import { useRef, useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import type { LoomListEntry } from "@intloom/kernel";
import { common, describeError, loomUpgradeHint } from "../../i18n/common.ts";
import { visibleFields } from "../../operations/fields.ts";
import { hasEntry, entryLabel, loomTitle } from "../../operations/entries.ts";
import {
  SubmissionUnknownError,
  type Loaded,
} from "../../operations/workspace.ts";
import { color, Footer, Line, useSingleKey } from "../ui/chrome.tsx";
import { canStart, createDraft } from "../setup/inputs.ts";
import { t } from "../ui/messages.ts";
import { move, plain, slot } from "../session/model.ts";
import type { Navigation } from "../navigation.ts";
import { useRead } from "../read.ts";
import { useModelStatus } from "../settings/data.ts";
import { ConfirmChange, type Change } from "./versions.tsx";

export function loomLabel(entry: LoomListEntry) {
  return entry.status === "available" ? entry.name : entry.packageName;
}
export function loomDescription(entry: LoomListEntry, dataDir?: string) {
  if (entry.status === "available")
    return entry.description ?? entry.packageName;
  return (
    loomUpgradeHint(entry.error.details, dataDir)?.command ??
    entry.error.message
  );
}
function Description({ loaded }: { loaded: Loaded }) {
  const groups = hasEntry(loaded) ? visibleFields(loaded) : [];
  return (
    <scrollbox
      focused
      flexGrow={1}
      minHeight={0}
      scrollX={false}
      contentOptions={{ gap: 1 }}
    >
      <Line fg={color.focus}>
        {`${plain(loomTitle(loaded))}  v${loaded.loom.version}  ·  ${loaded.entryKind ?? t.entries}`}
      </Line>
      <text fg={color.ink} wrapMode="char">
        {loaded.description ?? loaded.loom.name}
      </text>
      <text fg={color.muted} wrapMode="char">
        {`${loaded.usage === "project" ? t.projectOnly : t.standalone}\n${t.binding}  ${loaded.loom.name}@${loaded.loom.version}  ·  ${loaded.loom.source}\n${loaded.loom.directory}`}
      </text>
      {loaded.loom.buildId && (
        <text
          fg={color.muted}
          wrapMode="char"
        >{`${t.buildId}  ${loaded.loom.buildId}`}</text>
      )}
      {loaded.store && (
        <text
          fg={loaded.store.status === "ready" ? color.muted : color.pending}
          wrapMode="char"
        >
          {`${t.store}  ${t.packages.status[loaded.store.status]}  ${loaded.store.applied.join(" → ")}`}
        </text>
      )}
      <text fg={color.ink} wrapMode="char">
        {!hasEntry(loaded)
          ? loaded.entries
              ?.map((item) =>
                plain(
                  `${entryLabel(item, loaded.defaultEntry)}  ·  ${item.entryKind}  ${item.description ?? ""}`,
                ),
              )
              .join("\n")
          : t.inputs +
            "\n" +
            (groups.length
              ? groups
                  .map(
                    (fields) =>
                      fields
                        .map(
                          (field) =>
                            (field.label ?? field.key) +
                            (field.required ? " *" : "") +
                            "  " +
                            field.kind +
                            "  " +
                            field.description,
                        )
                        .join("\n") || t.noInput,
                  )
                  .join(`\n${t.or}\n`)
              : t.json)}
      </text>
      <text fg={color.ink} wrapMode="char">
        {t.workDir +
          "   " +
          ("path" in loaded.workDir
            ? loaded.workDir.path
            : loaded.workDir.source === "required"
              ? t.required
              : t.defaultDir)}
      </text>
      {loaded.permissions.length > 0 && (
        <text fg={color.muted} wrapMode="char">
          {`${t.permissions}  ${JSON.stringify(loaded.permissions)}`}
        </text>
      )}
      {loaded.requiredPurposes.length > 0 && (
        <text
          fg={color.ink}
          wrapMode="char"
        >{`${t.requiredPurposes}   ${loaded.requiredPurposes.join(", ")}`}</text>
      )}
      {loaded.missingPurposes.length > 0 && (
        <text fg={color.pending} wrapMode="char">
          {t.missingPurposes +
            "  " +
            loaded.missingPurposes.join(", ") +
            "\n" +
            t.modelsKey}
        </text>
      )}
      {loaded.store && loaded.store.status !== "ready" ? (
        <text fg={color.pending} wrapMode="char">
          {loaded.store.status === "incompatible"
            ? common.storeIncompatible
            : t.packages.migrateKey}
        </text>
      ) : (
        <Line>
          {!hasEntry(loaded)
            ? t.chooseEntry
            : canStart(loaded)
              ? t.direct
              : t.startSetup}
        </Line>
      )}
    </scrollbox>
  );
}
export function Explorer({
  nav,
  initial,
}: {
  nav: Navigation;
  initial: Loaded | undefined;
}) {
  const { api, projectDir } = nav;
  const { height } = useTerminalDimensions();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<"list" | "search" | "details" | "help">(
    initial ? "details" : "search",
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [change, setChange] = useState<Change>();
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const installed = useRead(
    "looms",
    initial ? undefined : () => api.listLooms(projectDir),
  );
  const entries = installed.data ?? [];
  const matches = entries.filter((item) =>
    [loomLabel(item), loomDescription(item), item.packageName]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const item = matches[index];
  const empty = installed.data?.length === 0 && !installed.error && !query;
  const searching = mode === "search" && !empty;
  const details = mode === "details";
  const help = mode === "help";
  const page = Math.max(1, Math.floor((height - 8) / 3));
  const offset = slot(index, matches.length, page);
  function load(name: string) {
    return api.resolveLoom({ name, ...(projectDir && { projectDir }) });
  }
  const preview = useRead(
    item?.packageName ?? "",
    details && item?.status === "available"
      ? () => load(item.packageName)
      : undefined,
  );
  const updated = useModelStatus(initial, api);
  const loaded = updated.loaded ?? preview.data;
  const upgradeName =
    !projectDir &&
    !initial &&
    (item?.status === "unavailable"
      ? !!loomUpgradeHint(item.error.details)
      : item?.source === "managed" || item?.source === "npm-global")
      ? item?.packageName
      : undefined;
  const packageKeys = [
    ...(!projectDir ? [t.packages.versionsKey] : []),
    ...(upgradeName ? [t.packages.upgradeKey] : []),
  ];
  const modelKey = loaded
    ? !!loaded.requiredPurposes.length
    : item?.status === "available";
  async function launch() {
    if (lock.current) return;
    if (item?.status === "unavailable") {
      setMessage(loomDescription(item, api.dataDir));
      return;
    }
    if (!loaded && !item) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    setNotice("");
    let target = loaded;
    try {
      if (!target && item) target = await load(item.packageName);
      if (!target) return;
      if (target.store?.status === "incompatible") {
        setMessage(common.storeIncompatible);
        return;
      }
      if (target.store?.status === "migration-required") {
        const { loom } = target;
        setChange(
          loom.source === "managed"
            ? { action: "use", name: loom.name, version: loom.version }
            : { action: "migrate", loom },
        );
        return;
      }
      if (
        !hasEntry(target) ||
        !canStart(target) ||
        nav.drafts.has(createDraft(target).id)
      )
        return nav.setup(target);
      const { runId } = await api.startRun(target, { input: {}, envNames: [] });
      nav.started(runId);
    } catch (error) {
      const text =
        error instanceof SubmissionUnknownError
          ? error.describe(t.unknown)
          : describeError(error);
      if (target)
        nav.setup(target, undefined, {
          message: text,
          unknown: error instanceof SubmissionUnknownError,
        });
      else setMessage(text);
    } finally {
      lock.current = false;
      setBusy(false);
      if (searching) setMode("list");
    }
  }
  useSingleKey((key) => {
    if (busy || change) return;
    const name = key.name;
    if (help) {
      if (name === "escape" || key.sequence === ".")
        setMode(initial ? "details" : "list");
      return;
    }
    if (name === "escape") {
      key.preventDefault();
      setMessage("");
      if (initial) nav.back();
      else if (details) setMode("list");
      else if (searching || query) {
        setQuery("");
        setIndex(0);
        setMode("list");
      } else nav.back();
      return;
    }
    if (name === "v" && !searching && !projectDir) {
      nav.go("versions");
      return;
    }
    if (installed.error) {
      if (name === "return") installed.refresh();
      return;
    }
    if (item && (name === "tab" || (!searching && ["[", "]"].includes(name)))) {
      key.preventDefault();
      setMode(details ? "list" : "details");
      return;
    }
    if (searching) {
      if (name === "down" && item) {
        key.preventDefault();
        setMode("list");
      }
      return;
    }
    if (empty) {
      if (!projectDir && name === "return") nav.go("versions");
      return;
    }
    if (name === "u" && upgradeName) {
      setMessage("");
      setChange({ action: "upgrade", name: upgradeName });
      return;
    }
    if (name === "m" && modelKey) {
      if (loaded) nav.models({ loom: loaded.loom, entryId: loaded.entryId });
      else if (item)
        nav.models({
          name: item.packageName,
          ...(projectDir && { projectDir }),
        });
      return;
    }
    if (name === "return") {
      key.preventDefault();
      void launch();
      return;
    }
    if (key.sequence === "/" && !initial) {
      key.preventDefault();
      setMode("search");
      return;
    }
    if (key.sequence === ".") {
      setMode("help");
      return;
    }
    if (!details && move(name, page)) {
      setIndex(
        Math.max(0, Math.min(matches.length - 1, index + move(name, page))),
      );
      setMessage("");
    }
  });
  if (change)
    return (
      <ConfirmChange
        api={api}
        change={change}
        close={(receipt) => {
          setChange(undefined);
          if (receipt) {
            setNotice(receipt);
            installed.refresh();
            preview.refresh();
            updated.invalidate();
          }
        }}
      />
    );
  const error = installed.error || preview.error || updated.error || message;
  return (
    <>
      {!initial && !empty && (
        <box height={1} flexShrink={0} flexDirection="row">
          <text fg={searching ? color.focus : color.muted}>
            {`${t.find}  `}
          </text>
          <input
            value={query}
            focused={searching && !busy && !installed.error}
            onInput={(v) => {
              setQuery(v);
              setIndex(0);
            }}
            onSubmit={() => void launch()}
            flexGrow={1}
            placeholder={searching ? t.loomPrompt : t.search}
            textColor={color.ink}
            focusedTextColor={color.ink}
            focusedBackgroundColor={color.canvas}
            cursorColor={color.focus}
            placeholderColor={color.muted}
          />
        </box>
      )}
      <Line fg={color.muted}>
        {projectDir ?? t.looms}
        {installed.data ? `   ${matches.length} / ${entries.length}` : ""}
      </Line>
      {help ? (
        <scrollbox focused flexGrow={1}>
          <Line>{t.help}</Line>
          <text fg={color.muted} wrapMode="char">
            {[
              t.searchHint,
              t.loomHelp,
              ...packageKeys,
              t.modelsKey,
              t.direct,
              t.startSetup,
            ].join("\n\n")}
          </text>
        </scrollbox>
      ) : details && loaded ? (
        <Description loaded={loaded} />
      ) : (
        <box flexGrow={1} minHeight={0} marginTop={1} gap={1} overflow="hidden">
          {details ? (
            <text wrapMode="char">
              {item?.status === "unavailable"
                ? plain(loomDescription(item, api.dataDir))
                : preview.error
                  ? ""
                  : t.loading}
            </text>
          ) : matches.length ? (
            matches.slice(offset, offset + page).map((entry) => {
              const active = item === entry;
              return (
                <box
                  key={entry.packageName}
                  height={2}
                  flexShrink={0}
                  backgroundColor={active ? color.surface : color.canvas}
                  paddingX={1}
                >
                  <box height={1} flexDirection="row">
                    <text
                      fg={active ? color.focus : color.ink}
                      flexGrow={1}
                      minWidth={0}
                      wrapMode="none"
                      truncate
                    >
                      <strong>
                        {(active ? "› " : "  ") + plain(loomLabel(entry))}
                      </strong>
                    </text>
                    <Line fg={color.muted}>
                      {entry.status === "available"
                        ? `v${entry.version}`
                        : t.unavailable}
                    </Line>
                  </box>
                  <Line fg={color.muted}>
                    {`  ${plain(loomDescription(entry, api.dataDir))}`}
                  </Line>
                </box>
              );
            })
          ) : (
            !error && (
              <>
                <Line>
                  {!installed.data
                    ? t.loading
                    : empty
                      ? t.noLooms
                      : t.noMatches}
                </Line>
                {empty && (
                  <Line fg={projectDir ? color.muted : color.focus}>
                    {projectDir ? t.enableInProject : t.installLoom}
                  </Line>
                )}
              </>
            )
          )}
        </box>
      )}
      {notice && <Line fg={color.focus}>{notice}</Line>}
      {error && (
        <text fg={color.failed} maxHeight={3}>
          {error}
        </text>
      )}
      <Footer
        navigationEnabled={!searching && !help && !busy}
        hints={
          help
            ? [t.back, t.scroll, t.close]
            : busy
              ? [t.busy]
              : installed.error
                ? [t.retry, t.back]
                : empty
                  ? [t.back]
                  : searching
                    ? [t.goList, t.startKey, t.tabDetails, t.back]
                    : details
                      ? [
                          loaded?.store?.status === "migration-required"
                            ? t.packages.migrateKey
                            : loaded && !hasEntry(loaded)
                              ? t.chooseEntry
                              : t.startKey,
                          ...packageKeys,
                          ...(modelKey ? [t.modelsKey] : []),
                          t.back,
                          t.scroll,
                          t.more,
                        ]
                      : [
                          t.startKey,
                          ...packageKeys,
                          ...(modelKey ? [t.modelsKey] : []),
                          t.search,
                          t.tabDetails,
                          t.select,
                          t.back,
                          t.more,
                        ]
        }
      />
    </>
  );
}
