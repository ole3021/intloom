import type { ComponentProps } from "react";
import { IconArrowUpRight } from "@tabler/icons-react";
import { useSiteLanguage } from "../site.ts";

export function TerminalLink({
  href,
  children,
  className = "",
  ...props
}: ComponentProps<"a"> & { href: string }) {
  const external = /^https?:\/\//.test(href);
  const anchor = href.startsWith("#");
  const zh = useSiteLanguage() === "zh";
  return (
    <a
      className={`terminal-link ${className}`.trimEnd()}
      href={zh && href.startsWith("/") ? `/zh${href}` : href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      {...props}
    >
      {!external && <span aria-hidden="true">{anchor ? "#" : "["}</span>}
      {children}
      {external ? (
        <IconArrowUpRight size="1em" aria-hidden="true" />
      ) : (
        !anchor && <span aria-hidden="true">]</span>
      )}
      {external && (
        <span className="sr-only">
          {zh ? "（在新标签页打开）" : " (opens in a new tab)"}
        </span>
      )}
    </a>
  );
}
