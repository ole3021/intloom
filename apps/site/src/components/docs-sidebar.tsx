import type { SidebarItem } from "@rspress/core";
import {
  useActiveMatcher,
  useLocation,
  useSidebar,
} from "@rspress/core/runtime";
import { Link } from "@rspress/core/theme-original";
import { IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";
import { useSiteLanguage } from "../site.ts";

// Scroll only the navigation pane so deep links keep their reading position.
function revealCurrent(link: HTMLAnchorElement | null) {
  const pane = link?.closest("aside");
  if (!pane || !link) return;
  const bounds = pane.getBoundingClientRect();
  const title = pane.querySelector("button[data-current]");
  const top = bounds.top + (title?.getBoundingClientRect().height ?? 0);
  const item = link.getBoundingClientRect();
  if (item.top < top || item.bottom > bounds.bottom)
    pane.scrollTop += item.top - bounds.top - (bounds.height - item.height) / 2;
}

export function Sidebar() {
  const groups = useSidebar();
  const active = useActiveMatcher();
  const zh = useSiteLanguage() === "zh";
  const overview = zh ? "本章概览" : "Overview";
  const { pathname } = useLocation();
  const [previousPage, setPreviousPage] = useState(pathname);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Keep manually opened groups, but reveal the next article before measuring it.
  if (pathname !== previousPage) {
    setPreviousPage(pathname);
    setExpanded(
      Object.fromEntries(Object.entries(expanded).filter(([, open]) => open)),
    );
  }

  return (
    <nav aria-label={zh ? "文档目录" : "Documentation"}>
      {groups.map((group) => {
        if (!("items" in group)) return null;
        const articles = group.items.filter(
          (item): item is SidebarItem => "link" in item && !("items" in item),
        );
        const key = articles[0]?.link.replace(/^\/zh\//, "/");
        if (!key) return null;
        const current = articles.find(({ link }) => active(link));
        const open = expanded[key] ?? !!current;
        return (
          <div key={key}>
            <button
              className="rp-sidebar-group rp-sidebar-item"
              type="button"
              aria-expanded={open}
              data-current={current ? true : undefined}
              onClick={({ currentTarget }) => {
                // Keep the sticky title in view when its list disappears.
                const chapter = currentTarget.parentElement;
                const pane = currentTarget.closest("aside");
                if (open && chapter && pane)
                  pane.scrollTop = Math.min(pane.scrollTop, chapter.offsetTop);
                setExpanded({ ...expanded, [key]: !open });
              }}
            >
              {group.text}
              <IconChevronRight size={16} aria-hidden="true" />
            </button>
            <div hidden={!open}>
              {articles.map((article) => (
                <Link
                  key={article.link}
                  href={article.link}
                  ref={open && article === current ? revealCurrent : undefined}
                  className={`rp-sidebar-item rp-sidebar-item--group-item${article === current ? " rp-sidebar-item--active" : ""}`}
                  aria-current={article === current ? "page" : undefined}
                  data-context={article.context}
                >
                  <span className="rp-sidebar-item__left">
                    {article.text === group.text ? overview : article.text}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
