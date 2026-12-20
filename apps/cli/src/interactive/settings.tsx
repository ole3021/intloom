import type { ModelPurpose } from "@intloom/kernel/protocol";
import { useRef, useState } from "react";
import { describeError } from "../i18n/common.ts";
import type { ModelTarget, Navigation } from "./navigation.ts";
import { useRead } from "./read.ts";
import { color, Footer, Line, useSingleKey } from "./ui/chrome.tsx";
import { t } from "./ui/messages.ts";
import { Guide } from "./settings/guide.tsx";
import type { GuideStart } from "./settings/controls.tsx";
import { purposes, readSettings } from "./settings/data.ts";
import { Models } from "./settings/models.tsx";
import { Providers } from "./settings/providers.tsx";

export function Settings({
  nav,
  target,
}: {
  nav: Navigation;
  target: ModelTarget | undefined;
}) {
  const fromSetup = target && "loom" in target && target.guide;
  const [guide, setGuide] = useState<GuideStart | undefined>(
    fromSetup ? {} : undefined,
  );
  const [providers, setProviders] = useState(false);
  const [providerView] = useState(() => ({ focus: "", query: "" }));
  const [purpose, focusPurpose] = useState<ModelPurpose>();
  const [editGlobal, setEditGlobal] = useState(!target);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { data, error, refresh } = useRead("settings", () =>
    readSettings(nav.api, target, editGlobal, nav.projectDir),
  );
  function reset() {
    setFailure("");
    setNotice("");
  }
  async function perform(operation: () => Promise<string>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    reset();
    try {
      setNotice(await operation());
      refresh();
    } catch (cause) {
      setFailure(describeError(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useSingleKey((key) => {
    if (data && !error) return;
    if (key.name === "escape") nav.back();
    else if (key.name === "return" || key.name === "u") refresh();
  });
  const general =
    !data || data.scope.scope === "global" || editGlobal
      ? t.management.global
      : data.scope.scope === "project"
        ? t.projectModels
        : t.loomModels;
  const canGuide =
    editGlobal || !target || purposes.some((key) => data?.required.has(key));
  const view = data && {
    ...data,
    editGlobal: editGlobal && data.scope.scope !== "global",
  };
  if (guide && view && !error && (canGuide || guide.requested)) {
    return (
      <Guide
        data={view}
        api={nav.api}
        target={target}
        start={guide}
        settings={() => {
          setGuide(undefined);
          refresh();
        }}
        close={(message) => {
          if (fromSetup) return nav.back(message);
          setGuide(undefined);
          setNotice(message ?? "");
          refresh();
        }}
      />
    );
  }
  const Panel = providers ? Providers : Models;
  return (
    <>
      <box
        height={2}
        flexShrink={0}
        flexDirection="row"
        border={["bottom"]}
        borderColor={color.rule}
      >
        <Line fg={color.muted}>
          <span fg={providers ? color.muted : color.focus}>
            {providers ? t.management.title : `[${t.management.title}]`}
          </span>
          {"   "}
          <span fg={providers ? color.focus : color.muted}>
            {providers ? `[${t.providers}]` : t.providers}
          </span>
          {"   "}
          {providers ? t.management.shared : general}
        </Line>
      </box>
      {failure || error ? (
        <text fg={color.failed} wrapMode="char" maxHeight={3}>
          {failure || error}
        </text>
      ) : (
        notice && <Line fg={color.focus}>{notice}</Line>
      )}
      {view && !error ? (
        <Panel
          canGuide={canGuide}
          providerView={providerView}
          purpose={purpose}
          focusPurpose={focusPurpose}
          editScope={(global) => {
            reset();
            setEditGlobal(global);
          }}
          guide={(start) => {
            reset();
            setGuide(start);
          }}
          data={view}
          api={nav.api}
          busy={busy}
          perform={perform}
          toggle={() => {
            reset();
            setProviders(!providers);
          }}
          back={nav.back}
          refresh={() => {
            reset();
            refresh();
          }}
        />
      ) : (
        <>
          <box flexGrow={1}>{!error && <Line>{t.loading}</Line>}</box>
          <Footer hints={[t.retry, t.back]} />
        </>
      )}
    </>
  );
}
