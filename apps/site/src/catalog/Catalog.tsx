import {
  IconBook2,
  IconBrain,
  IconCode,
  IconPlus,
  IconSearch,
  IconSitemap,
} from "@tabler/icons-react";
import { useLayoutEffect, useState } from "react";
import { useHead, useLocation, useNavigate } from "@rspress/core/runtime";
import { showCaseLinks } from "../../content/cases.ts";
import { catalogCopy, catalogText, modelLabel } from "../../content/catalog.ts";
import entries from "../../data/looms.yaml";
import { useSiteLanguage } from "../site.ts";
import { AnimatedList } from "./AnimatedList.tsx";
import { LoomDetails, type DetailTab } from "./LoomDetails.tsx";
import "../styles/catalog.css";

const componentIcons = {
  Code: IconCode,
  Agent: IconBrain,
  Skill: IconBook2,
  Workflow: IconSitemap,
};

const listings = entries.map((item) => ({
  ...item,
  cases: __CASE_SUMMARIES__.filter((study) => study.loomId === item.id),
  searchText:
    `${item.title} ${catalogText(item, "en")} ${catalogText(item, "zh")}`.toLowerCase(),
}));

export default function Catalog() {
  const lang = useSiteLanguage();
  const t = catalogCopy[lang];
  useHead({ title: `${t.title} · Intloom` });
  const { search, hash, state } = useLocation();
  const navigate = useNavigate();
  // Static HTML contains the full list. Apply the visitor's URL after hydration.
  const [params, setParams] = useState<URLSearchParams>();
  useLayoutEffect(() => setParams(new URLSearchParams(search)), [search]);
  const query = params?.get("q") ?? "";
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = listings.filter((item) =>
    terms.every((term) => item.searchText.includes(term)),
  );
  const selected = params && listings.find((item) => item.id === hash.slice(1));
  const tab = params?.get("tab");

  function detailSearch(tab: DetailTab = "overview") {
    const next = new URLSearchParams(search);
    if (tab === "overview") next.delete("tab");
    else next.set("tab", tab);
    return next.toString();
  }

  function filter(value: string) {
    const next = new URLSearchParams(detailSearch());
    if (value) next.set("q", value);
    else next.delete("q");
    setParams(next);
    navigate({ search: next.toString() }, { replace: true });
  }

  return (
    <main id="main" className="frame catalog" tabIndex={-1}>
      <header className="catalog-intro">
        <div>
          <h1 className="square-stop">{t.title}</h1>
          <p>{t.intro}</p>
        </div>
        <label className="search-box">
          <IconSearch size={16} aria-hidden="true" />
          <span className="sr-only">{t.search}</span>
          <input
            id="catalog-search"
            type="search"
            placeholder={t.search}
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        </label>
      </header>
      <section className="ledger" aria-label={t.title}>
        <div className="ledger-heading">
          <span>{t.packages}</span>
          <span role="status">
            {matches.length} / {listings.length}
          </span>
        </div>
        <AnimatedList className="records">
          {matches.map((item) => (
            <li key={item.id} id={item.id}>
              <button
                className="record"
                type="button"
                aria-haspopup="dialog"
                onClick={() =>
                  navigate(
                    { search: detailSearch(), hash: item.id },
                    { state: { openerId: item.id } },
                  )
                }
              >
                <span className="record-number" aria-hidden="true">
                  {String(listings.indexOf(item) + 1).padStart(2, "0")}
                </span>
                <span className="record-copy">
                  <strong>{item.title}</strong>
                  <span>{item.summary[lang]}</span>
                </span>
                <span className="record-meta">
                  <code className="record-package">{item.packageName}</code>
                  <span className="record-conditions">
                    {modelLabel(item, lang)}
                    {showCaseLinks && item.cases.length > 0 && (
                      <>
                        {" "}
                        · <em>{t.count(item.cases.length)}</em>
                      </>
                    )}
                  </span>
                  {item.components.length > 0 && (
                    <span className="record-components">
                      {item.components.map((name) => {
                        const Icon = componentIcons[name];
                        return (
                          <span
                            key={name}
                            title={name}
                            role="img"
                            aria-label={name}
                          >
                            <Icon size={18} aria-hidden="true" />
                          </span>
                        );
                      })}
                    </span>
                  )}
                </span>
                <IconPlus size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </AnimatedList>
        {matches.length === 0 && (
          <div className="no-results">
            <h2>{t.empty}</h2>
            <button type="button" onClick={() => filter("")}>
              {t.reset}
            </button>
          </div>
        )}
      </section>
      {selected && (
        <LoomDetails
          item={selected}
          items={matches.includes(selected) ? matches : [selected]}
          cases={showCaseLinks || tab === "cases" ? selected.cases : []}
          openerId={state?.openerId}
          tab={
            tab === "use" || (tab === "cases" && selected.cases.length > 0)
              ? tab
              : "overview"
          }
          select={(id, tab) =>
            navigate(
              { search: detailSearch(tab), hash: id },
              { replace: true, state },
            )
          }
          close={() => {
            if (state?.openerId) navigate(-1);
            else navigate({ search: detailSearch() }, { replace: true });
          }}
        />
      )}
    </main>
  );
}
