import { useLocation, usePage } from "@rspress/core/runtime";
import logo from "../../assets/logo.svg";
import { showCaseLinks } from "../../content/cases.ts";
import { LanguageSwitch } from "./language-switch.tsx";
import { SiteSearch } from "./site-search.tsx";
import { TerminalLink } from "./terminal-link.tsx";

export function SiteHeader() {
  const { page } = usePage();
  const { pathname } = useLocation();
  const zh = page.lang === "zh";
  const home = zh ? "/zh/" : "/";
  const path = pathname.replace(/\.html$/, "").replace(/\/$/, "");
  const catalog = path === "/looms" || path === "/zh/looms";
  const cases = path === `${home}cases` || path.startsWith(`${home}cases/`);
  const docs = page.pageType === "doc";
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
        <TerminalLink href="/looms" aria-current={catalog ? "page" : undefined}>
          looms
        </TerminalLink>
        {showCaseLinks && (
          <TerminalLink
            href="/cases"
            aria-current={
              cases
                ? path === `${home}cases`
                  ? "page"
                  : "location"
                : undefined
            }
          >
            {zh ? "案例" : "cases"}
          </TerminalLink>
        )}
        <TerminalLink
          href="/docs/"
          aria-current={
            docs
              ? path === "/docs" || path === "/zh/docs"
                ? "page"
                : "location"
              : undefined
          }
        >
          {zh ? "文档" : "docs"}
        </TerminalLink>
      </nav>
      <SiteSearch
        key={`${page.lang}:${page.version}`}
        label={zh ? "搜索" : "Search"}
      />
      <LanguageSwitch />
      <TerminalLink href="https://github.com/ole3021/intloom">
        GitHub
      </TerminalLink>
    </header>
  );
}
