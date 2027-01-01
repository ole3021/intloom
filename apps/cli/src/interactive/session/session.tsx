import { common } from "../../i18n/common.ts";
import { useEffect, useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import { readLoomOutcome } from "@intloom/loom-sdk";
import type { Row, RunList } from "../../operations/workspace.ts";
import {
  color,
  Field,
  Footer,
  Heading,
  Line,
  Menu,
  useSingleKey,
} from "../ui/chrome.tsx";
import { Inbox } from "./inbox.tsx";
import { date, t } from "../ui/messages.ts";
import {
  inScope,
  matchingQuestions,
  move,
  plain,
  project,
  scopes,
  slot,
  status,
  title,
  valueText,
  type Scope,
} from "./model.ts";
import type { Navigation } from "../navigation.ts";
import { useRead } from "../read.ts";
import { loopText, stepText } from "../../operations/progress.ts";

function rowColor(row: Row) {
  return inScope(row, "failed")
    ? color.failed
    : matchingQuestions(row).length || row.state?.interruption || row.pause
      ? color.pending
      : color.muted;
}
function Preview({
  selected,
  nav,
  wide,
}: {
  selected: Row;
  nav: Navigation;
  wide: boolean;
}) {
  const { runId, loom, state } = selected;
  const { data, error } = useRead(
    runId + selected.updatedAt,
    selected.status.kind === "ended" ? () => nav.api.result(runId) : undefined,
    0,
    130,
  );
  const result = data?.status === "ready" ? data.outcome : undefined;
  const loop = result || !state ? undefined : loopText(state);
  const summary =
    result?.error?.message ??
    readLoomOutcome(result?.value)?.summary ??
    (result && valueText(result.value));
  const body =
    selected.hits?.[0]?.excerpt ??
    matchingQuestions(selected)[0]?.question.question ??
    state?.interruption?.reason ??
    summary ??
    stepText(state?.workflow, !!selected.pause) ??
    error ??
    status(selected);
  if (!wide)
    return (
      <box height={3} flexShrink={0} border={["top"]} borderColor={color.rule}>
        <Line fg={color.muted}>
          {`${runId}   ·   ${loom.name}@${loom.version}`}
        </Line>
        <Line>{plain(loop ?? body)}</Line>
      </box>
    );
  return (
    <box
      width="38%"
      height="100%"
      border={["left"]}
      borderColor={color.rule}
      paddingLeft={1}
      overflow="hidden"
    >
      <Line fg={color.focus}>
        <strong>{title(selected)}</strong>
      </Line>
      <Line fg={rowColor(selected)}>
        {`${status(selected)}  ·  ${date(selected.createdAt)}`}
      </Line>
      <Line>{runId}</Line>
      <Line fg={color.muted}>{`${loom.name}@${loom.version}`}</Line>
      <Line fg={color.muted}>{project(selected) ?? t.standalone}</Line>
      {loop && <Line>{plain(loop)}</Line>}
      <box flexGrow={1} minHeight={0} overflow="hidden" marginTop={1}>
        <text wrapMode="char" fg={color.ink}>
          {plain(body)}
        </text>
      </box>
      {result && (
        <Line fg={color.muted}>
          {t.files +
            " " +
            result.files.length +
            " · " +
            t.outputs +
            " " +
            t[result.outputs.status]}
        </Line>
      )}
    </box>
  );
}
function Table({
  rows,
  selected,
  width,
}: {
  rows: Row[];
  selected: Row;
  width: number;
}) {
  return (
    <box flexGrow={1} minWidth={0} overflow="hidden">
      {[undefined, ...rows].map((row) => {
        const active = selected === row;
        return (
          <box
            key={row?.runId ?? "header"}
            flexDirection="row"
            columnGap={1}
            height={1}
            flexShrink={0}
            backgroundColor={active ? color.surface : color.canvas}
          >
            <text
              minWidth={0}
              flexGrow={1}
              fg={active ? color.focus : row ? color.ink : color.muted}
              wrapMode="none"
              truncate
            >
              {(active ? "› " : "  ") + (row ? title(row) : t.title)}
            </text>
            {width >= 65 && (
              <text width={14} fg={color.muted} wrapMode="none" truncate>
                {row ? (row.displayName ?? row.loom.name) : "Loom"}
              </text>
            )}
            {width >= 86 && (
              <text width={14} fg={color.muted} wrapMode="none" truncate>
                {row
                  ? (stepText(row.state?.workflow, !!row.pause) ??
                    row.entryKind)
                  : t.step}
              </text>
            )}
            {width >= 100 && (
              <text width={10} fg={color.muted} wrapMode="none" truncate>
                {row ? row.runId.slice(0, 8) : t.fullId}
              </text>
            )}
            <text
              width={12}
              fg={row ? rowColor(row) : color.muted}
              wrapMode="none"
              truncate
            >
              {row ? status(row) : t.status}
            </text>
            {width >= 48 && (
              <text
                width={18}
                textAlign="right"
                fg={color.muted}
                wrapMode="none"
                truncate
              >
                {row ? date(row.createdAt) : `${t.created} ↓`}
              </text>
            )}
          </box>
        );
      })}
    </box>
  );
}

export function Session({ nav, inbox }: { nav: Navigation; inbox: boolean }) {
  const { height, width } = useTerminalDimensions();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>(inbox ? "pending" : "all");
  const [loom, setLoom] = useState<string>();
  const [dir, setDir] = useState<string>();
  const [cursor, setCursor] = useState<{ id?: string; index: number }>({
    index: 0,
  });
  const [panel, setPanel] = useState<
    | "search"
    | "help"
    | "issues"
    | "filters"
    | "loom"
    | "project"
    | "inbox"
    | "quick"
    | "list"
  >(inbox ? "inbox" : "list");
  const text = query.trim();
  const {
    data,
    error: readError,
    refresh,
    partial,
  } = useRead<RunList>(
    text,
    nav.stopped
      ? undefined
      : (signal, progress) =>
          nav.api.listRuns(text || undefined, signal, progress),
    5000,
    text ? 180 : 0,
  );
  const error = nav.stopped ? common.stopped : readError;
  const complete = !!data && !partial;
  const rows = data?.entries ?? [];
  const issues = data?.issues ?? [];
  const matches = rows.filter(
    (row) =>
      (!loom || row.loom.name === loom) &&
      (dir === undefined || (project(row) ?? "") === dir),
  );
  const visible = matches.filter((row) => inScope(row, scope));
  const existing = visible.findIndex((row) => row.runId === cursor.id);
  const index =
    existing >= 0
      ? existing
      : Math.max(0, Math.min(cursor.index, visible.length - 1));
  const selected = visible[index];
  const id = selected?.runId;
  useEffect(() => {
    if (id && (complete || !cursor.id || existing >= 0))
      setCursor({ id, index });
  }, [id, index, complete, cursor.id, existing]);
  const wide = width >= 112 && height >= 25;
  const page = Math.max(1, height - (wide ? 10 : 13));
  const start = slot(index, visible.length, page);
  const searching = panel === "search";
  const filter = panel === "loom" || panel === "project" || panel === "filters";
  const processing = panel === "inbox" || panel === "quick";
  const question = selected && matchingQuestions(selected)[0];
  const help = panel === "help";
  const showFilters = !!loom || dir !== undefined || text;
  const empty =
    complete &&
    !rows.length &&
    !showFilters &&
    scope === "all" &&
    !error &&
    !searching;
  const clearSearch = () => {
    setQuery("");
    setPanel("list");
  };
  function setGroup(group: Scope) {
    setScope(group);
    setCursor({ index: 0 });
  }
  useSingleKey((key) => {
    if (processing) return;
    const name = key.name;
    if (help || panel === "issues") {
      if (name === "escape" || key.sequence === ".") setPanel("list");
      return;
    }
    if (filter) {
      if (name === "escape") setPanel("list");
      return;
    }
    if (searching) {
      if (name === "escape" || name === "down") {
        key.preventDefault();
        if (name === "escape") clearSearch();
        else setPanel("list");
      }
      return;
    }
    const delta = move(name, page);
    if (delta) {
      const next = Math.max(0, Math.min(visible.length - 1, index + delta));
      setCursor({ index: next });
      return;
    }
    if (["left", "right", "[", "]", "tab"].includes(name)) {
      key.preventDefault();
      const step = name === "left" || name === "[" ? -1 : 1;
      setGroup(
        scopes[
          (scopes.indexOf(scope) + step + scopes.length) % scopes.length
        ] ?? "all",
      );
    }
    if (key.sequence === "/") {
      key.preventDefault();
      setPanel("search");
      return;
    }
    if (key.sequence === ".") setPanel("help");
    if (name === "n") nav.go("looms");
    if (name === "s") nav.go("service");
    if (name === "u") refresh();
    if (name === "i" && issues.length) setPanel("issues");
    if (name === "escape") clearSearch();
    if (name === "f") setPanel("filters");
    if (name === "l") setPanel("loom");
    if (name === "m" && selected)
      nav.models({ loom: selected.loom, entryId: selected.entryId });
    if (name === "p") setPanel("project");
    if (name === "a" && question) setPanel("quick");
    if (name === "b" && scope === "pending" && question) setPanel("inbox");
    if (name === "return") {
      if (selected) nav.detail(selected.runId, selected.hits?.[0]);
      else if (error) refresh();
      else if (complete) {
        if (scope !== "all") setGroup("all");
        else if (dir !== undefined) setDir(undefined);
        else if (loom) setLoom(undefined);
        else if (text) clearSearch();
        else nav.go("looms");
      }
    }
  });
  if (processing)
    return (
      <Inbox
        nav={nav}
        rows={
          panel === "quick"
            ? visible.filter((row) => row.runId === cursor.id)
            : visible
        }
        initial={question?.questionId}
        error={error}
        refresh={refresh}
        loading={!complete && !error}
        onBack={() => {
          if (inbox) nav.back();
          else setPanel("list");
        }}
      />
    );
  const hints = [
    ...(issues.length ? [t.issuesKey] : []),
    t.modelsKey,
    t.quick,
    t.batch,
    t.details,
    t.search,
    t.filters,
    t.groups,
    t.new,
    t.services,
    t.refresh,
    t.back,
  ];
  if (panel === "issues")
    return (
      <>
        <Heading title={t.unsupportedRecord} />
        <scrollbox focused flexGrow={1} scrollX={false}>
          {issues.map((id) => (
            <Line key={id}>{id}</Line>
          ))}
        </scrollbox>
        <Footer hints={[t.back, t.scroll]} navigationEnabled={false} />
      </>
    );
  if (help)
    return (
      <>
        <Heading title={t.help} />
        <scrollbox focused flexGrow={1}>
          <text fg={color.ink} wrapMode="char">
            {[...hints, t.loomFilter, t.projectFilter, t.searchHint].join("\n")}
          </text>
        </scrollbox>
        <Footer hints={[t.back, t.close, t.scroll]} navigationEnabled={false} />
      </>
    );
  if (filter) {
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (!inScope(row, scope)) continue;
      const path = project(row) ?? "";
      if (
        panel === "loom"
          ? dir !== undefined && dir !== path
          : loom && loom !== row.loom.name
      )
        continue;
      const key = panel === "loom" ? row.loom.name : path;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const items =
      panel === "filters"
        ? [
            { value: "loom", name: t.package, description: loom ?? t.all },
            { value: "project", name: t.project, description: dir ?? t.all },
            { value: "clear", name: t.clearFilters, description: "" },
          ]
        : [
            { value: "*", name: t.all, description: t.clearFilters },
            ...Array.from(counts, ([value, count]) => ({
              name: value || t.standalone,
              value,
              description: complete ? `${count} Run` : t.loading,
            })),
          ];
    return (
      <>
        <Heading title={t.filters} />
        <Menu
          key={panel}
          items={items}
          onPick={(value) => {
            if (panel === "filters") {
              if (value === "loom" || value === "project") {
                setPanel(value);
                return;
              }
              setLoom(undefined);
              setDir(undefined);
            } else if (panel === "loom")
              setLoom(value === "*" ? undefined : value);
            else setDir(value === "*" ? undefined : value);
            setPanel("list");
            setCursor({ index: 0 });
          }}
        />
        <Footer hints={[t.choose, t.select, t.back]} />
      </>
    );
  }
  if (empty)
    return (
      <>
        <Line fg={color.muted}>{t.runs}</Line>
        <box flexGrow={1} justifyContent="center" paddingLeft={2}>
          <Line fg={color.muted}>{t.empty}</Line>
          <Line fg={color.focus}>
            <strong>{`› ${t.chooseLoom}`}</strong>
          </Line>
          <Line fg={color.muted}>{t.workspaceHint}</Line>
          {!!issues.length && (
            <Line fg={color.pending}>{`${t.issuesKey}  ${issues.length}`}</Line>
          )}
        </box>
        <Footer hints={[t.new, t.search, t.more]} />
      </>
    );
  return (
    <>
      {searching ? (
        <Field
          value={query}
          placeholder={t.searchHint}
          onInput={setQuery}
          onSubmit={() => setPanel("list")}
        />
      ) : (
        <Line fg={color.muted}>
          {showFilters
            ? [loom, dir === "" ? t.standalone : dir, text && `/ ${query}`]
                .filter(Boolean)
                .join("  ·  ")
            : t.runs}
        </Line>
      )}
      <box
        height={2}
        flexShrink={0}
        flexDirection="row"
        border={["bottom"]}
        borderColor={color.rule}
      >
        <Line fg={color.muted}>
          {(width < 60 ? [scope] : scopes).map((name) => {
            const label =
              t[name] +
              " " +
              (complete
                ? matches.filter((row) => inScope(row, name)).length
                : "…");
            return (
              <span key={name} fg={scope === name ? color.focus : color.muted}>
                {(scope === name ? `[${label}]` : label) +
                  (width >= 80 ? "   " : " ")}
              </span>
            );
          })}
        </Line>
      </box>
      {partial && (
        <Line
          fg={color.pending}
        >{`${t.loadedCount}  ${rows.length} Run · ${t.loading}`}</Line>
      )}
      {error && (
        <Line fg={color.failed}>{(data ? `${t.stale} · ` : "") + error}</Line>
      )}
      {!!issues.length && (
        <Line
          fg={color.pending}
        >{`${t.issuesKey}  ${issues.length}  ·  ${t.unsupportedRecord}`}</Line>
      )}
      <box flexGrow={1} minHeight={0} flexDirection="row" overflow="hidden">
        {selected ? (
          <>
            <Table
              rows={visible.slice(start, start + page)}
              selected={selected}
              width={wide ? Math.floor(width * 0.6) : width - 4}
            />
            {wide && <Preview selected={selected} nav={nav} wide />}
          </>
        ) : (
          !error && (
            <box flexGrow={1} paddingTop={1}>
              <Line>{!complete ? t.loading : t.noResults}</Line>
              {complete && <Line fg={color.muted}>{t.reset}</Line>}
            </box>
          )
        )}
      </box>
      {!wide && selected && (
        <Preview selected={selected} nav={nav} wide={false} />
      )}
      <Footer
        navigationEnabled={!searching}
        hints={
          searching
            ? [t.apply, t.goList, t.back]
            : [
                ...(question ? [t.quick] : []),
                ...(selected ? [t.details] : error ? [t.retry] : []),
                t.search,
                t.new,
                t.more,
              ]
        }
      />
    </>
  );
}
