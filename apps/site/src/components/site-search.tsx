import { useSiteLanguage } from "../site.ts";
import { PageSearcher } from "@rspress/core/dist/theme/components/Search/logic/search.js";
import { usePage, useSite } from "@rspress/core/runtime";
import {
  type DefaultMatchResultItem,
  Link,
} from "@rspress/core/theme-original";
import { IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

export function SiteSearch({ label }: { label: string }) {
  const zh = useSiteLanguage() === "zh";
  const { page } = usePage();
  const { site } = useSite();
  const [index, setIndex] = useState<PageSearcher | "error">();
  const [metaKey, setMetaKey] = useState("");
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  // The theme hook hides initialization errors. Keep the ready index across
  // dialog opens, and allow a failed download to be retried with the same query.
  useEffect(() => {
    if (!open || index) return;
    const searcher = new PageSearcher({
      ...site.search,
      currentLang: page.lang,
      currentVersion: page.version,
    });
    let active = true;
    searcher.init().then(
      () => {
        if (active) setIndex(searcher);
      },
      () => {
        if (active) setIndex("error");
      },
    );
    return () => {
      active = false;
    };
  }, [open, index, page.lang, page.version, site.search]);
  useEffect(() => {
    setMetaKey(/Mac|iPhone|iPod|iPad/i.test(navigator.platform) ? "⌘" : "Ctrl");
    function handleKey(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.code !== "KeyK" ||
        !(event.ctrlKey || event.metaKey)
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      if (dialog.current?.open) dialog.current.close();
      else if (!document.querySelector("dialog[open]")) setOpen(true);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);
  useEffect(() => {
    if (!open) return;
    // Let the native dialog restore the focused control, even for a shortcut.
    if (document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
    dialog.current?.showModal();
  }, [open]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="rp-search-button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className="rp-search-button__content">
          <IconSearch size={16} aria-hidden="true" />
          <span className="rp-search-button__word">{label}</span>
        </span>
        <span className="rp-search-button__hotkey" aria-hidden="true">
          <span>{metaKey}</span>
          <span>K</span>
        </span>
      </button>
      <dialog
        className="site-search"
        aria-label={label}
        ref={dialog}
        closedby="any"
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls =
            event.currentTarget.querySelectorAll<HTMLElement>("input, button");
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.target !== (event.shiftKey ? first : last)) return;
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }}
        onClose={() => setOpen(false)}
      >
        {open && (
          <SearchPanel
            zh={zh}
            index={index}
            retry={() => setIndex(undefined)}
            close={() => dialog.current?.close()}
          />
        )}
      </dialog>
    </>
  );
}

function SearchPanel({
  zh,
  index,
  retry,
  close,
}: {
  zh: boolean;
  index: PageSearcher | "error" | undefined;
  retry: () => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<
    DefaultMatchResultItem[] | null | "error"
  >(null);
  const [current, setCurrent] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const selected = useRef<HTMLAnchorElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (!index || index === "error" || !query.trim()) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      index.match(query.trim()).then(
        (groups) => {
          if (!active) return;
          const unique = new Map<string, DefaultMatchResultItem>();
          for (const group of groups) {
            if (group.renderType !== "default") continue;
            for (const item of group.result) {
              if (!unique.has(item.link)) unique.set(item.link, item);
            }
          }
          setResults([...unique.values()]);
        },
        () => {
          if (active) setResults("error");
        },
      );
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [index, query]);
  const items = Array.isArray(results) ? results : [];
  let status = "";
  if (index === "error") {
    status = zh ? "无法加载搜索索引" : "Could not load the search index.";
  } else if (query.trim()) {
    if (results === null) status = zh ? "正在搜索…" : "Searching…";
    else if (results === "error")
      status = zh ? "搜索失败，请重试" : "Search failed. Try again.";
    else if (!items.length) status = zh ? "没有匹配结果" : "No results found";
    else
      status = zh
        ? `${items.length} 条结果`
        : items.length === 1
          ? "1 result"
          : `${items.length} results`;
  }
  const placeholder = zh ? "搜索站点和文档" : "Search the site";
  return (
    <>
      <div className="search-field">
        <IconSearch size={20} aria-hidden="true" />
        <input
          ref={input}
          className="rp-search-panel__input"
          role="combobox"
          aria-label={placeholder}
          aria-autocomplete="list"
          aria-expanded={items.length > 0}
          aria-controls="site-search-results"
          aria-activedescendant={
            items.length ? `site-hit-${current}` : undefined
          }
          inputMode="search"
          autoComplete="off"
          placeholder={placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setResults(null);
            setCurrent(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !items.length) return;
            if (event.key === "Enter") {
              event.preventDefault();
              selected.current?.click();
            }
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              const next = (current + step + items.length) % items.length;
              setCurrent(next);
              document
                .getElementById(`site-hit-${next}`)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <button
          type="button"
          aria-label={zh ? "关闭搜索" : "Close search"}
          onClick={close}
        >
          <IconX size={18} aria-hidden="true" />
        </button>
        {index === "error" && (
          <button
            type="button"
            onClick={() => {
              input.current?.focus();
              retry();
            }}
          >
            {zh ? "重试" : "Retry"}
          </button>
        )}
      </div>
      <p role="status" className={items.length ? "sr-only" : "search-status"}>
        {status}
      </p>
      <div
        id="site-search-results"
        role="listbox"
        aria-busy={
          index === undefined ||
          (!!query.trim() && index !== "error" && results === null)
        }
        aria-label={zh ? "搜索结果" : "Search results"}
        hidden={!items.length}
      >
        {items.map((item, index) => {
          const text = item.type === "content" ? item.statement : item.header;
          const start = item.highlightInfoList[0]?.start ?? 0;
          const end = start + item.query.length;
          return (
            <Link
              key={item.link}
              id={`site-hit-${index}`}
              ref={current === index ? selected : null}
              className="rp-suggest-item rp-suggest-item__link"
              role="option"
              aria-selected={index === current}
              tabIndex={-1}
              href={item.link}
              onMouseMove={() => setCurrent(index)}
              onClick={close}
            >
              {item.type === "content" && (
                <small>
                  {item.title}
                  {item.title !== item.header && ` / ${item.header}`}
                </small>
              )}
              <span>
                {text.slice(0, start)}
                <mark>{text.slice(start, end)}</mark>
                {text.slice(end)}
              </span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
