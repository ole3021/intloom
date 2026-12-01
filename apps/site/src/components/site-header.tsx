import { PageContext, useLocation } from "@rspress/core/runtime";
import { useContext } from "react";
import logo from "../../assets/logo.svg";
import { SiteSearch } from "./site-search.tsx";
import { TerminalLink } from "./terminal-link.tsx";

export function SiteHeader() {
  const { data: page, setData } = useContext(PageContext);
  const zh = page.lang === "zh";
  const home = zh ? "/zh/" : "/";
  const path = useLocation()
    .pathname.replace(/\.html$/, "")
    .replace(/\/$/, "");
  const catalog = path === "/looms" || path === "/zh/looms";
  const docs = page.pageType === "doc";
  const bilingual = catalog || path === "" || path === "/zh";
  const targetLang = zh ? "en" : "zh";
  const languageLabel = !bilingual
    ? "Available in English only"
    : zh
      ? "切换到英文"
      : "Switch to Chinese";
  return (
    <header className="site-header">
      <a
        className="site-brand"
        href={home}
        aria-label={zh ? "Intloom 首页" : "Intloom home"}
      >
        <img src={logo} alt="" />
      </a>
      <nav aria-label={zh ? "主导航" : "Main navigation"}>
        <TerminalLink
          href={`${home}looms`}
          aria-current={catalog ? "page" : undefined}
        >
          <span className="nav-label">looms</span>
        </TerminalLink>
        <TerminalLink
          href="/docs/"
          aria-current={
            docs ? (path === "/docs" ? "page" : "location") : undefined
          }
        >
          <span className="nav-label">{zh ? "文档" : "docs"}</span>
        </TerminalLink>
      </nav>
      <SiteSearch label={zh ? "搜索" : "Search"} />
      <button
        type="button"
        className="language-switch"
        disabled={!bilingual}
        aria-label={languageLabel}
        title={languageLabel}
        onClick={() => setData?.({ ...page, lang: targetLang })}
      >
        {bilingual && <span aria-hidden="true">{"{"}</span>}
        <span className="language-code" lang={bilingual ? targetLang : "en"}>
          {bilingual && targetLang === "zh" ? "中" : "EN"}
        </span>
        {bilingual && <span aria-hidden="true">{"}"}</span>}
      </button>
      <TerminalLink href="https://github.com/ole3021/intloom">
        GitHub
      </TerminalLink>
    </header>
  );
}
