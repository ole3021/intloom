import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRenderer } from "@opentui/react";
import {
  LoomError,
  type ProviderInfo,
  type ProviderConfig,
} from "@intloom/kernel/protocol";
import { describeError } from "../../i18n/common.ts";
import type { WorkspaceApi } from "../../operations/workspace.ts";
import { color, Footer, Line } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";
import { Connection, EnabledModels } from "./connection.tsx";
import { Confirm, List, type Option } from "./controls.tsx";
import { providerName, selectable, type SettingsData } from "./data.ts";

export function useProviderAuthorization(api: WorkspaceApi) {
  const renderer = useRenderer();
  return async (
    { type, instance }: ProviderInfo,
    action: "login" | "logout",
  ) => {
    await renderer.suspend();
    try {
      await api.authorizeProvider(type, instance, action);
    } finally {
      await renderer.resume();
    }
  };
}

export type ConnectionTarget = {
  type: string;
  instance: string;
  info?: ProviderInfo;
};

type Action =
  | { kind: "create"; instance: string; config: ProviderConfig }
  | { kind: "enable"; config: ProviderConfig }
  | { kind: "login" | "check" };
type Recovery = "check" | "review" | "retry";

export function Connect({
  data,
  api,
  initial,
  back,
  done,
}: {
  data: SettingsData;
  api: WorkspaceApi;
  initial: ConnectionTarget | undefined;
  back: (refresh?: boolean) => void;
  done: (info: ProviderInfo) => void;
}) {
  const [type, setType] = useState(initial?.type ?? "");
  const [info, setInfo] = useState(initial?.info);
  const [login, setLogin] = useState(false);
  const [pending, setPending] = useState<
    "enable" | "busy" | "sync" | "checking"
  >();
  const [failure, setFailure] = useState<{
    message: string;
    recovery: Recovery;
  }>();
  const lock = useRef(false);
  const authorize = useProviderAuthorization(api);
  const templates = data.catalog.providers;
  const template = templates[type];
  const review = () => back(true);

  async function perform(action: Action) {
    if (lock.current) return;
    lock.current = true;
    setPending(action.kind === "enable" ? "enable" : "busy");
    setFailure(undefined);
    let recovery: Recovery = "retry";
    try {
      let current = info;
      if (action.kind === "create") {
        recovery = "review";
        current = await api.saveProvider({
          type,
          ...(action.instance && { instance: action.instance }),
          config: action.config,
          create: true,
        });
        recovery = "retry";
        // An unsuccessful login must resume this instance, including its generated ID.
        setInfo(current);
      }
      if (!current) return;
      const { instance, catalogSource } = current;
      if (action.kind === "enable") {
        current = await api.saveProvider({
          type,
          instance,
          create: false,
          config: action.config,
          previous: current.config,
        });
      }
      const signin =
        action.kind === "login" ||
        (action.kind === "create" && current.status === "required");
      if (signin) {
        await authorize(current, "login");
        setLogin(false);
      }
      const account = catalogSource === "account";
      if (
        action.kind === "check" ||
        signin ||
        (account && action.kind === "create" && current.status === "authorized")
      ) {
        recovery = "check";
        setPending(account ? "sync" : "checking");
        const [updated] = await api.listProviders({
          type,
          instance,
          ...(account && { refresh: true }),
        });
        if (!updated) throw new Error(t.notFound);
        current = updated;
      }
      setInfo(current);
      if (selectable(current)) done(current);
    } catch (cause) {
      if (
        recovery === "review" &&
        cause instanceof LoomError &&
        cause.type === "validation"
      )
        recovery = "retry";
      setFailure({ message: describeError(cause), recovery });
    } finally {
      setPending(undefined);
      lock.current = false;
    }
  }

  const loadAccount = useEffectEvent(() => {
    if (
      info?.status === "authorized" &&
      info.catalogStatus === "not_loaded" &&
      !failure
    )
      void perform({ kind: "check" });
  });
  useEffect(() => {
    loadAccount();
  }, []);

  if (!type)
    return (
      <>
        <Line fg={color.focus}>{t.selectTemplate}</Line>
        <List
          rows={Object.entries(templates).map(([key, item]) => ({
            id: key,
            label: item.name,
            detail:
              item.catalog.source === "account" &&
              item.fields.authMethod?.fixed === "api_key"
                ? t.connect.syncKey
                : t.connect.templates[item.catalog.source],
            pick: () => setType(key),
          }))}
          onBack={back}
          hints={[t.choose, t.select]}
        />
      </>
    );
  if (!template)
    return (
      <List
        rows={[{ label: t.updateRequired, detail: type, pick: back }]}
        onBack={back}
        hints={[t.choose]}
      />
    );

  const error = failure && (
    <text fg={color.failed} wrapMode="char" maxHeight={3}>
      {failure.message}
    </text>
  );
  if (failure?.recovery === "review")
    return (
      <>
        {error}
        <text fg={color.pending} wrapMode="word">
          {t.connect.unknown}
        </text>
        <List
          rows={[{ label: t.connect.retryCheck, pick: review }]}
          onBack={review}
          hints={[t.choose]}
        />
      </>
    );
  if (!info)
    return (
      <>
        {error}
        <Connection
          template={template}
          info={undefined}
          guide={{
            ...(initial && { instance: initial.instance }),
            additional: data.providers.some((item) => item.type === type),
          }}
          busy={!!pending}
          back={
            initial
              ? back
              : () => {
                  setType("");
                  setFailure(undefined);
                }
          }
          save={(instance, config) =>
            void perform({ kind: "create", instance, config })
          }
        />
      </>
    );

  const title = `${template.name} · ${providerName(info)}`;
  if (pending && pending !== "enable")
    return (
      <>
        <Line fg={color.focus}>{title}</Line>
        <box flexGrow={1}>
          <Line>{pending === "busy" ? t.busy : t.connect[pending]}</Line>
        </box>
        <Footer hints={[]} navigationEnabled={false} />
      </>
    );

  const checkFailed = failure?.recovery === "check";
  if (login || (info.status === "required" && !checkFailed))
    return (
      <>
        {error}
        <Confirm
          question={[
            `${t.connect.saved} · ${title}`,
            `${info.baseUrl} · ${info.protocol}`,
            info.authMethod === "chatgpt_oauth"
              ? t.connect.browser
              : t.connect.key,
            t.connect.continue,
          ].join("\n")}
          busy={false}
          back={login ? () => setLogin(false) : review}
          accept={() => void perform({ kind: "login" })}
        />
      </>
    );

  const account = info.catalogSource === "account";
  const unavailable = info.status === "unavailable";
  if (
    checkFailed ||
    unavailable ||
    (account && (info.catalogStatus !== "synced" || !info.candidates.length))
  ) {
    const sync = account && !unavailable;
    const message = unavailable
      ? t.connect.keyStore
      : checkFailed
        ? ""
        : info.catalogStatus === "stale"
          ? t.connect.cached
          : info.catalogStatus === "synced"
            ? t.emptyCatalog
            : t.catalogStatus.error;
    const rows: Option[] = [
      {
        label: sync ? t.connect.retrySync : t.connect.retryCheck,
        pick: () => void perform({ kind: "check" }),
      },
    ];
    if (sync) rows.push({ label: t.login, pick: () => setLogin(true) });
    return (
      <>
        <Line fg={color.focus}>{title}</Line>
        <Line>
          {checkFailed
            ? t.connect.saved
            : `${t.connect.saved} · ${t.authState[info.status]}`}
        </Line>
        {message && (
          <text fg={color.pending} wrapMode="word">
            {message}
          </text>
        )}
        {error ??
          (info.catalogError && (
            <Line fg={color.failed}>{info.catalogError}</Line>
          ))}
        <List compact rows={rows} hints={[t.choose]} onBack={review} />
      </>
    );
  }

  return (
    <>
      <Line fg={color.focus}>
        {template.name} · {t.enabledModels}
      </Line>
      {error}
      <EnabledModels
        data={data}
        template={template}
        info={info}
        requireModel
        busy={!!pending}
        back={review}
        save={(config) => void perform({ kind: "enable", config })}
      />
    </>
  );
}
