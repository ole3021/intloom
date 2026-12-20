import { useActiveMatcher, useSidebar } from "@rspress/core/runtime";
import { Link } from "@rspress/core/theme-original";
import { IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";
import { useSiteLanguage } from "../site.ts";

export function Sidebar() {
  const groups = useSidebar();
  const active = useActiveMatcher();
  const zh = useSiteLanguage() === "zh";
  const [expanded, setExpanded] = useState<string[]>([]);

  return (
    <nav aria-label={zh ? "文档目录" : "Documentation"}>
      {groups.map((group) => {
        if (!("items" in group)) return null;
        const links = group.items.flatMap((item) =>
          "link" in item && item.link
            ? [{ href: item.link, text: item.text }]
            : [],
        );
        const key = links[0]?.href.replace(/^\/zh\//, "/");
        if (!key) return null;
        const current = links.some(({ href }) => active(href));
        const open = current || expanded.includes(key);
        return (
          <div key={key}>
            <button
              className="rp-sidebar-group rp-sidebar-item"
              type="button"
              aria-expanded={open}
              disabled={current}
              onClick={() =>
                setExpanded(
                  open
                    ? expanded.filter((value) => value !== key)
                    : [...expanded, key],
                )
              }
            >
              {group.text}
              <IconChevronRight size={16} aria-hidden="true" />
            </button>
            <div hidden={!open}>
              {links.map(({ href, text }) => (
                <Link
                  key={href}
                  href={href}
                  className={`rp-sidebar-item rp-sidebar-item--group-item${active(href) ? " rp-sidebar-item--active" : ""}`}
                  aria-current={active(href) ? "page" : undefined}
                >
                  <span className="rp-sidebar-item__left">{text}</span>
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
