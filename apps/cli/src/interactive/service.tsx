import { useRef, useState } from "react";
import { describeError } from "../i18n/common.ts";
import type { ServiceView } from "../operations/workspace.ts";
import {
  color,
  Footer,
  Heading,
  Line,
  Menu,
  useSingleKey,
} from "./ui/chrome.tsx";
import { t } from "./ui/messages.ts";
import { plain, title } from "./session/model.ts";
import type { Navigation } from "./navigation.ts";
import type { useRead } from "./read.ts";

type Confirmation = { action: "stop" | "restart"; view: ServiceView };
export function Service({
  nav,
  status,
}: {
  nav: Navigation;
  status: ReturnType<typeof useRead<ServiceView>>;
}) {
  const [confirm, setConfirm] = useState<Confirmation>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { data, error, refresh } = status;
  async function perform(action: "start" | "stop" | "restart") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      const view = await nav.api.service(
        action,
        !!confirm,
        confirm?.view.info?.instanceId,
      );
      if (view.confirmationRequired && action !== "start") {
        setConfirm({ action, view });
        return;
      }
      setNotice(
        t[
          action === "restart"
            ? "restarted"
            : action === "stop"
              ? "stopped"
              : "connected"
        ],
      );
    } catch (cause) {
      setNotice(describeError(cause));
    } finally {
      lock.current = false;
      setBusy(false);

      refresh();
    }
    setConfirm(undefined);
  }
  useSingleKey((key) => {
    if (busy) return;
    if (confirm) {
      if (key.name === "y") void perform(confirm.action);
      if (["escape", "n", "return"].includes(key.name)) setConfirm(undefined);
    } else if (key.name === "escape") nav.back();
    else if (key.name === "u" || (error && key.name === "return")) refresh();
  });
  const view = confirm?.view ?? data;
  const info = view?.info;
  return (
    <>
      <Heading
        title={confirm ? t[confirm.action] : t.service}
        note={confirm ? t.impact : t.noStart}
      />
      {info ? (
        <>
          <Line>
            {info.instanceId +
              " · Kernel " +
              info.kernelVersion +
              " / " +
              info.protocolVersion}
          </Line>
          <text fg={color.muted} wrapMode="char">
            {info.dataDir}
          </text>
          <Line fg={color.pending}>
            {`${t.activeRuns}  ${view?.active.length}`}
          </Line>
        </>
      ) : (
        <Line>{view ? t.stopped : t.loading}</Line>
      )}
      <scrollbox flexGrow={1} minHeight={1} focused={!!confirm} scrollX={false}>
        {!confirm && info?.upgrade && (
          <>
            <Line
              fg={color.muted}
            >{`${t.upgradeReport}  ${info.upgrade.upgradeId}`}</Line>
            {info.upgrade.resumed.map((id) => (
              <Line key={id}>{`${t.resumed}  ${id}`}</Line>
            ))}
            {info.upgrade.paused.map(({ runId, message }) => (
              <text
                key={runId}
                fg={color.pending}
                wrapMode="char"
              >{`${t.paused}  ${runId}  ${plain(message)}`}</text>
            ))}
          </>
        )}
        {view?.active.map((row) => (
          <Line key={row.runId}>{`${row.runId}   ${title(row)}`}</Line>
        ))}
      </scrollbox>
      {error && <text fg={color.failed}>{error}</text>}
      {notice && <text fg={color.pending}>{notice}</text>}
      {!busy && !confirm && !error && view && (
        <box height={info ? 5 : 2}>
          <Menu
            items={
              info
                ? [
                    { value: "stop", name: t.stop, description: t.impact },
                    {
                      value: "restart",
                      name: t.restart,
                      description: t.restarted,
                    },
                  ]
                : [{ value: "start", name: t.start, description: t.sameDir }]
            }
            onPick={(action) => {
              if (action === "start") void perform(action);
              else if (action === "stop" || action === "restart")
                setConfirm({ action, view });
            }}
          />
        </box>
      )}
      <Footer
        navigationEnabled={!busy && !confirm}
        hints={
          busy
            ? [t.busy]
            : confirm
              ? [t.noKey, t.yesKey]
              : [error ? t.retry : t.choose, t.select, t.refresh, t.back]
        }
      />
    </>
  );
}
