import { useHead, useLocation } from "@rspress/core/runtime";
import { useLayoutEffect } from "react";
import type { CaseSummary } from "../../config/cases.ts";
import { caseCopy } from "../../content/cases.ts";
import { TerminalLink } from "../components/terminal-link.tsx";
import { useSiteLanguage } from "../site.ts";
import { CaseHighlight } from "./CaseHighlight.tsx";

export default function CaseIndex({ items }: { items: CaseSummary[] }) {
  const lang = useSiteLanguage();
  const copy = caseCopy[lang];
  useHead({ title: `${copy.indexTitle} · Intloom` });
  const { hash } = useLocation();
  useLayoutEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <main id="main" className="frame case-index" tabIndex={-1}>
      <header className="case-intro">
        <h1 className="square-stop">{copy.indexTitle}</h1>
        <p>{copy.indexIntro}</p>
      </header>
      {items.map((item, index) => {
        const path = `${lang === "zh" ? "/zh" : ""}/cases/${item.id}`;
        return (
          <article id={item.id} key={item.id}>
            <div className="case-meta">
              <div>
                <span aria-hidden="true">{"///"}</span>
                {String(index + 1).padStart(2, "0")}
                <span>
                  {item.loomTitle} {item.version}
                </span>
              </div>
              <span>{item.scope[lang]}</span>
            </div>
            <div className="case-lead">
              <div>
                <h2>
                  <a href={path}>{item.title[lang]}</a>
                </h2>
                <p>{item.summary[lang]}</p>
                <div className="case-actions">
                  <a className="case-primary" href={path}>
                    {copy.readCase}
                  </a>
                  <TerminalLink href={`/looms#${item.loomId}`}>
                    {copy.viewLoom}
                  </TerminalLink>
                </div>
              </div>
              <CaseHighlight item={item} />
            </div>
          </article>
        );
      })}
    </main>
  );
}
