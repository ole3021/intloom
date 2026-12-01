import {
  IconArrowLeft,
  IconArrowRight,
  IconX,
  IconSearch,
  IconEye,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useHead } from "@rspress/core/runtime";
import { useScrollAfterNav } from "@rspress/core/theme-original";
import entries from "../../data/looms.yaml";
import type { LoomListing } from "../../config/catalog.ts";
import { SiteLink } from "../components/site-link.tsx";
import { AnimatedList } from "../components/motion/animated-list.tsx";
import { useSiteLanguage } from "../site.ts";
import "../styles/catalog.css";

const labels = {
  en: {
    title: "Loom index",
    intro:
      "Find a reusable capability by the input you have and the result you need.",
    search: "Search Looms",
    filter: "Filter by entry type",
    all: "All types",
    count: "Looms",
    detail: "Loom details",
    empty: "No matching Looms",
    reset: "Clear filters",
    previous: "Previous",
    next: "Next",
    close: "Close",
    input: "Input",
    output: "Output",
    guide: "Read the guide",
    entry: "Entry",
    counter: "of",
  },
  zh: {
    title: "Loom 目录",
    intro: "按手头的输入和想得到的结果，寻找可以复用的能力。",
    search: "搜索 Loom",
    filter: "按入口类型筛选",
    all: "全部类型",
    count: "个 Loom",
    detail: "Loom 详情",
    empty: "没有匹配的 Loom",
    reset: "清除筛选",
    previous: "上一个",
    next: "下一个",
    close: "关闭",
    input: "输入",
    output: "输出",
    guide: "阅读指南（英文）",
    entry: "入口",
    counter: "/",
  },
} as const;
const kinds = [...new Set(entries.map((item) => item.kind))];

export default function Catalog() {
  useScrollAfterNav();
  const lang = useSiteLanguage();
  const t = labels[lang];
  useHead({ title: `${t.title} · Intloom` });
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [selected, setSelected] = useState<LoomListing | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = entries.filter((item) => {
    const text = [
      item.id,
      item.title,
      item.kind,
      item.summary[lang],
      item.input[lang],
      item.output[lang],
    ]
      .join(" ")
      .toLowerCase();
    return (
      (!kind || item.kind === kind) &&
      terms.every((term) => text.includes(term))
    );
  });
  const index = selected ? matches.indexOf(selected) : -1;
  function move(offset: number) {
    setSelected(
      matches[(index + offset + matches.length) % matches.length] ?? null,
    );
  }
  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
  }, [selected]);
  return (
    <main id="main" className="frame catalog" tabIndex={-1}>
      <header className="catalog-intro">
        <div className="index-heading">
          <div>
            <h1>
              {t.title}
              <em>.</em>
            </h1>
            <p>{t.intro}</p>
          </div>
          <div className="file-count">
            <span>{String(entries.length).padStart(2, "0")}</span>
            <small>{t.count}</small>
          </div>
        </div>
      </header>
      <section className="ledger" aria-label={t.title}>
        <div className="filters">
          <label className="search-box">
            <IconSearch size={20} aria-hidden="true" />
            <span className="sr-only">{t.search}</span>
            <input
              type="search"
              placeholder={t.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <fieldset className="filter-group">
            <legend className="sr-only">{t.filter}</legend>
            {["", ...kinds].map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={type === kind}
                onClick={() => setKind(type)}
              >
                {type || t.all}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="ledger-heading">
          <span>{t.entry}</span>
          <span role="status">
            {matches.length} {t.counter} {entries.length}
          </span>
        </div>
        <AnimatedList className="records">
          {matches.map((item) => (
            <li key={item.id} id={item.id}>
              <button
                className="record"
                type="button"
                aria-haspopup="dialog"
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setSelected(item);
                }}
              >
                <span className="record-number">
                  {String(entries.indexOf(item) + 1).padStart(2, "0")}
                </span>
                <span className="record-copy">
                  <strong>{item.title}</strong>
                  <span>{item.summary[lang]}</span>
                </span>
                <span className="record-meta">{item.kind}</span>
                <IconEye size={20} aria-hidden="true" />
              </button>
            </li>
          ))}
        </AnimatedList>
        {matches.length === 0 && (
          <div className="no-results">
            <h2>{t.empty}</h2>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setKind("");
              }}
            >
              {t.reset}
            </button>
          </div>
        )}
      </section>
      <dialog
        ref={dialog}
        className="dossier"
        aria-labelledby="loom-title"
        onClose={() => {
          setSelected(null);
          opener.current?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            move(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        {selected && (
          <article className="dossier-paper">
            <header className="dossier-bar">
              <span className="live-dot">{t.detail}</span>
              <button type="button" onClick={() => dialog.current?.close()}>
                <IconX size={16} aria-hidden="true" />
                {t.close}
              </button>
            </header>
            <div className="paper-body">
              <div className="paper-title">
                <small>
                  {selected.kind} / {selected.id}
                </small>
                <h2 id="loom-title">{selected.title}</h2>
                <p>{selected.summary[lang]}</p>
              </div>
              <dl className="execution-grid">
                <div>
                  <dt>{t.input}</dt>
                  <dd>{selected.input[lang]}</dd>
                </div>
                <div>
                  <dt>{t.output}</dt>
                  <dd>{selected.output[lang]}</dd>
                </div>
              </dl>
              <SiteLink href={selected.guide}>{t.guide}</SiteLink>
            </div>
            <div className="pager">
              <button
                type="button"
                disabled={matches.length < 2}
                onClick={() => move(-1)}
              >
                <IconArrowLeft size={16} aria-hidden="true" />
                {t.previous}
              </button>
              <span role="status">
                {index + 1} / {matches.length}
              </span>
              <button
                type="button"
                disabled={matches.length < 2}
                onClick={() => move(1)}
              >
                {t.next}
                <IconArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </article>
        )}
      </dialog>
    </main>
  );
}
