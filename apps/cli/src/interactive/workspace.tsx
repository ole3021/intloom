import { Settings } from "./settings.tsx";
import { Activity, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Renderable } from "@opentui/core";
import { useRenderer, useTerminalDimensions } from "@opentui/react";
import type { RunHit } from "@intloom/kernel/protocol";
import type { Loaded, WorkspaceOptions } from "../operations/workspace.ts";
import { hasEntry } from "../operations/entries.ts";
import type { Navigation, Page, ModelTarget } from "./navigation.ts";
import type { QuestionDraft } from "./detail/question.tsx";
import { color, OpenPalette } from "./ui/chrome.tsx";
import { t } from "./ui/messages.ts";
import { useRead } from "./read.ts";
import { Session } from "./session/session.tsx";
import { Detail } from "./detail/detail.tsx";
import { Explorer } from "./explorer/explorer.tsx";
import { Entries } from "./explorer/entries.tsx";
import { Versions } from "./explorer/versions.tsx";
import { Palette } from "./ui/palette.tsx";
import { Setup } from "./setup/setup.tsx";
import { createDraft, type Draft } from "./setup/inputs.ts";
import { Service } from "./service.tsx";

type Route =
  | { name: Exclude<Page, "settings">; targeted?: boolean }
  | { name: "settings"; target?: ModelTarget }
  | { name: "detail"; runId: string; hit: RunHit | undefined }
  | { name: "entries"; loaded: Loaded }
  | { name: "setup"; draft: Draft };
export function Workspace({
  api,
  initialRunId,
  initialLoom,
  initialProjectDir: projectDir,
}: WorkspaceOptions) {
  const [routes, setRoutes] = useState<Route[]>(() =>
    initialRunId
      ? [{ name: "detail", runId: initialRunId, hit: undefined }]
      : [
          {
            name: initialLoom || projectDir ? "looms" : "runs",
            targeted: !!initialLoom,
          },
        ],
  );
  const [palette, setPalette] = useState(false);
  const [drafts] = useState(() => new Map<string, Draft>());
  const [answers] = useState(() => new Map<string, QuestionDraft>());
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(timer);
  }, [notice]);
  const renderer = useRenderer();
  const previousFocus = useRef<Renderable | null>(null);
  function commands() {
    previousFocus.current = renderer.currentFocusedRenderable;
    setPalette(true);
  }
  useLayoutEffect(() => {
    if (!palette) {
      previousFocus.current?.focus();
      previousFocus.current = null;
    }
  }, [palette]);
  const current = routes.at(-1);
  function push(route: Route) {
    previousFocus.current = null;
    setPalette(false);
    setNotice("");
    setRoutes((previous) => {
      const at = previous.findIndex(
        (page) =>
          page.name === route.name &&
          (route.name !== "detail" ||
            (page.name === "detail" && page.runId === route.runId)) &&
          (route.name !== "setup" ||
            (page.name === "setup" && page.draft.id === route.draft.id)),
      );
      return [...(at >= 0 ? previous.slice(0, at) : previous), route];
    });
  }
  const service = useRead(
    current?.name === "service" ? "service" : "status",
    (signal) => api.service("status", false, undefined, signal),
    5000,
  );
  const { width, height } = useTerminalDimensions();
  const nav: Navigation = {
    api,
    stopped: !!service.data && !service.data.info,
    projectDir,
    drafts,
    answers,
    models: (target) => push({ name: "settings", target }),
    resumeDraft: (draft) => push({ name: "setup", draft }),
    go: (name) => push({ name }),
    back(message = "") {
      setNotice(message);
      setRoutes((previous) =>
        previous.length > 1 ? previous.slice(0, -1) : [{ name: "runs" }],
      );
    },
    detail: (runId, hit) => push({ name: "detail", runId, hit }),
    setup(loaded, previous, error) {
      if (!hasEntry(loaded)) return push({ name: "entries", loaded });
      const fresh = createDraft(loaded, previous);
      const draft = drafts.get(fresh.id) ?? fresh;
      if (error) {
        draft.error = error.message;
        draft.unknown = error.unknown;
        drafts.set(draft.id, draft);
      }
      push({ name: "setup", draft });
    },
    started(runId) {
      setRoutes([{ name: "runs" }, { name: "detail", runId, hit: undefined }]);
      setNotice(`${t.runCreated} · ${runId.slice(0, 8)}`);
      service.refresh();
    },
  };
  function view(route: Route) {
    switch (route.name) {
      case "runs":
      case "inbox":
        return <Session nav={nav} inbox={route.name === "inbox"} />;
      case "versions":
        return <Versions nav={nav} />;
      case "looms":
        return (
          <Explorer
            key={route.targeted ? "target" : "library"}
            nav={nav}
            initial={route.targeted ? initialLoom : undefined}
          />
        );
      case "settings":
        return (
          <Settings
            key={JSON.stringify(route.target)}
            nav={nav}
            target={route.target}
          />
        );
      case "service":
        return <Service nav={nav} status={service} />;
      case "detail":
        return (
          <Detail
            key={JSON.stringify(route.hit)}
            nav={nav}
            runId={route.runId}
            hit={route.hit}
          />
        );
      case "setup":
        return <Setup nav={nav} draft={route.draft} />;
      case "entries":
        return (
          <Entries
            key={JSON.stringify(route.loaded.loom)}
            nav={nav}
            loaded={route.loaded}
          />
        );
    }
  }
  const pageInfo = palette ? t.workspace : current ? t[current.name] : "";
  const info = service.data?.info;
  const serviceText = service.error
    ? t.disconnected
    : info
      ? t.connected
      : service.data
        ? t.stopped
        : t.loading;
  const fullBrand = width >= 64;
  const center = notice
    ? Math.max(10, Math.min(54, width - 40))
    : fullBrand
      ? 11
      : 3;
  const left = Math.max(0, Math.floor((width - center) / 2));
  return (
    <box width="100%" height="100%" backgroundColor={color.canvas}>
      <box
        flexGrow={1}
        minHeight={0}
        paddingX={width >= 72 ? 2 : 1}
        paddingTop={height >= 20 ? 1 : 0}
      >
        <OpenPalette value={commands}>
          {routes.map((route) => (
            <Activity
              key={
                route.name +
                (route.name === "detail"
                  ? route.runId
                  : route.name === "setup"
                    ? route.draft.id
                    : "")
              }
              mode={!palette && route === current ? "visible" : "hidden"}
            >
              <box flexGrow={1} minHeight={0}>
                {view(route)}
              </box>
            </Activity>
          ))}
        </OpenPalette>
        {palette && <Palette nav={nav} onBack={() => setPalette(false)} />}
      </box>
      <box height={1} flexShrink={0} flexDirection="row">
        <text
          width={left}
          height={1}
          paddingLeft={1}
          wrapMode="none"
          truncate
          fg={color.muted}
        >
          {pageInfo}
        </text>
        <text
          width={center}
          height={1}
          textAlign="center"
          wrapMode="none"
          truncate
          fg={color.ink}
        >
          {notice || (
            <>
              <span fg={color.focus}>▰</span>
              <span fg={color.ink}>▰▰</span>
              {fullBrand && <span> intloom</span>}
            </>
          )}
        </text>
        <text
          width={Math.max(0, width - center - left)}
          height={1}
          textAlign="right"
          paddingRight={1}
          wrapMode="none"
          truncate
          fg={color.muted}
        >
          {info && left >= 38
            ? `${t.activeRuns} ${service.data?.active.length} · `
            : ""}
          <span
            fg={
              service.error ? color.pending : info ? color.focus : color.muted
            }
          >
            {(width >= 48 ? "Kernel " : "") + serviceText}
          </span>
        </text>
      </box>
    </box>
  );
}
