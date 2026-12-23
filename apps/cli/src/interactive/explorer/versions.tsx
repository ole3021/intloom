import { useRef, useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import type { PackageIdentity } from "@intloom/loom-sdk/framework";
import { LoomError } from "@intloom/kernel/protocol";
import type { Loaded, WorkspaceApi } from "../../operations/workspace.ts";
import { describeError, common } from "../../i18n/common.ts";
import { packageTarget } from "../../selection.ts";
import type { Navigation } from "../navigation.ts";
import { useRead } from "../read.ts";
import { move, plain, slot } from "../session/model.ts";
import {
  color,
  Field,
  Footer,
  Heading,
  Line,
  useSingleKey,
} from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";

const m = t.packages;
export type Change =
  | { action: "install" | "import"; name: string; version?: string | undefined }
  | { action: "upgrade"; name: string }
  | ({ action: "use" | "remove" } & PackageIdentity)
  | { action: "migrate"; loom: Loaded["loom"] };

export function ConfirmChange({
  api,
  change,
  close,
}: {
  api: WorkspaceApi;
  change: Change;
  close: (receipt?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const item = change.action === "migrate" ? change.loom : change;
  const target =
    "version" in item && item.version
      ? `${item.name}@${item.version}`
      : item.name;
  async function perform() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const { name } = item;
      switch (change.action) {
        case "upgrade": {
          const result = await api.upgradeLoom(name);
          close(
            `${result.status === "current" ? m.current : m.updated}  ${name}@${result.version}`,
          );
          break;
        }
        case "migrate":
          await api.migrateLoom(change.loom);
          close(`${m.migrated}  ${target}`);
          break;
        case "use":
          await api.setDefaultVersion({ name, version: change.version });
          close(`${m.default}  ${target}`);
          break;
        case "remove":
          await api.removeLoom({ name, version: change.version });
          close(`${m.removed}  ${target}`);
          break;
        default: {
          const result = await api.installLoom({
            name,
            ...(change.version && { version: change.version }),
            ...(change.action === "import" && { fromGlobal: true }),
          });
          close(
            `${m.installed}  ${name}@${result.version}${result.default ? ` · ${m.default}` : ""}`,
          );
        }
      }
    } catch (cause) {
      let message = describeError(cause, api.dataDir);
      if (
        cause instanceof LoomError &&
        cause.details?.reason === "migration-blocked"
      ) {
        for (const ids of [cause.details.open, cause.details.resumable])
          if (Array.isArray(ids))
            message += `\n${ids.map(String).map(plain).join("\n")}`;
      }
      setError(message);
      lock.current = false;
      setBusy(false);
    }
  }
  useSingleKey((key) => {
    if (busy) return;
    if (["escape", "return", "n"].includes(key.name)) close();
    if (!error && key.name === "y") void perform();
  });
  return (
    <>
      <Heading title={m[change.action]} note={target} />
      <scrollbox
        focused
        flexGrow={1}
        minHeight={1}
        scrollX={false}
        contentOptions={{ gap: 1 }}
      >
        <text fg={color.ink} wrapMode="char">
          {m.note[change.action]}
        </text>
        {change.action !== "remove" && (
          <text fg={color.pending} wrapMode="char">
            {m.risk}
          </text>
        )}
        {error && (
          <text fg={color.failed} wrapMode="char">
            {error}
          </text>
        )}
      </scrollbox>
      <Footer
        navigationEnabled={false}
        hints={
          busy
            ? [t.busy]
            : error
              ? [t.back, t.scroll]
              : [t.noKey, t.yesKey, t.scroll]
        }
      />
    </>
  );
}

export function Versions({ nav }: { nav: Navigation }) {
  const { api } = nav;
  const { height } = useTerminalDimensions();
  const list = useRead("versions", () => api.listInstallations());
  const [selection, setSelection] = useState(0);
  const [edit, setEdit] = useState<"install" | "import">();
  const [input, setInput] = useState("");
  const [change, setChange] = useState<Change>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = list.data ?? [];
  const index = Math.max(0, Math.min(rows.length - 1, selection));
  const selected = rows[index];
  const page = Math.max(1, Math.floor((height - 12) / 2));
  const first = slot(index, rows.length, page);
  async function install(action: "install" | "import", text: string) {
    try {
      const target = await packageTarget(text.trim());
      setEdit(undefined);
      setError("");
      setChange({ action, ...target });
    } catch {
      setError(m.target);
    }
  }
  async function open(identity: PackageIdentity) {
    setBusy(true);
    try {
      const loaded = await api.resolveLoom(identity);
      if (loaded.store?.status === "incompatible")
        setError(common.storeIncompatible);
      else if (loaded.store?.status === "migration-required")
        setChange({ action: "use", ...identity });
      else nav.setup(loaded);
    } catch (cause) {
      setError(describeError(cause, api.dataDir));
    } finally {
      setBusy(false);
    }
  }
  useSingleKey((key) => {
    if (busy || change) return;
    const name = key.name;
    if (edit) {
      if (name === "escape") {
        setEdit(undefined);
        setError("");
      }
      return;
    }
    setNotice("");
    setError("");
    if (name === "escape") return nav.back();
    if (name === "i" || name === "g") {
      key.preventDefault();
      setEdit(name === "i" ? "install" : "import");
      setInput("");
      return;
    }
    if (name === "r") list.refresh();
    if (!selected) return;
    const delta = move(name, page);
    if (delta)
      setSelection(Math.max(0, Math.min(rows.length - 1, index + delta)));
    const identity = { name: selected.name, version: selected.version };
    if (name === "return") void open(identity);
    if (name === "d") setChange({ action: "use", ...identity });
    if (name === "x") setChange({ action: "remove", ...identity });
    if (name === "u" && selected.default)
      setChange({ action: "upgrade", name: selected.name });
  });
  if (change)
    return (
      <ConfirmChange
        api={api}
        change={change}
        close={(receipt) => {
          setChange(undefined);
          if (receipt) setNotice(receipt);
          list.refresh();
        }}
      />
    );
  return (
    <>
      <Heading title={t.versions} note={m.hint} />
      {edit ? (
        <Field
          label={m[edit]}
          value={input}
          onInput={setInput}
          onSubmit={(text) => void install(edit, text)}
          placeholder="NAME[@VERSION]"
        />
      ) : (
        <Line fg={color.focus}>
          {[m.installKey, m.importKey, m.refresh].join("   ")}
        </Line>
      )}
      <box flexGrow={1} minHeight={1} marginTop={1} overflow="hidden">
        {!rows.length && !list.error && (
          <Line>{list.data ? m.empty : t.loading}</Line>
        )}
        {rows.slice(first, first + page).map((row) => {
          const active = selected === row;
          const store = row.store;
          return (
            <box
              key={`${row.name}@${row.version}`}
              height={2}
              backgroundColor={active ? color.surface : color.canvas}
            >
              <Line
                fg={active ? color.focus : color.ink}
              >{`${active ? "› " : "  "}${row.name}@${row.version}${row.default ? `  ·  ${m.default}` : ""}`}</Line>
              <Line
                fg={store.status === "ready" ? color.muted : color.pending}
              >{`  ${t.store}  ${m.status[store.status]}  ${store.applied.join(" → ")}`}</Line>
            </box>
          );
        })}
      </box>
      {selected && !edit && (
        <>
          <Line fg={color.muted}>{plain(selected.directory)}</Line>
          <Line>
            {[
              m.useKey,
              ...(selected.default ? [m.upgradeKey] : []),
              m.removeKey,
            ].join("   ")}
          </Line>
        </>
      )}
      {notice && <Line fg={color.focus}>{notice}</Line>}
      {(error || list.error) && (
        <text fg={color.failed} maxHeight={3} wrapMode="char">
          {error || list.error}
        </text>
      )}
      <Footer
        navigationEnabled={!edit && !busy}
        hints={
          busy
            ? [t.busy]
            : edit
              ? [t.apply, t.back]
              : [...(selected ? [m.setup, t.select] : []), t.back]
        }
      />
    </>
  );
}
