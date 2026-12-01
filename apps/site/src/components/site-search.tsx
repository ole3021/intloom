import { IconSearch } from "@tabler/icons-react";
import { NoSSR } from "@rspress/core/runtime";
import { SearchPanel } from "@rspress/core/theme-original";
import { useCallback, useEffect, useRef, useState } from "react";

export function SiteSearch({ label }: { label: string }) {
  const [focused, setFocused] = useState(false);
  const [metaKey, setMetaKey] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setMetaKey(/Mac|iPhone|iPod|iPad/i.test(navigator.platform) ? "⌘" : "Ctrl");
  }, []);
  const changeFocus = useCallback((next: boolean) => {
    setFocused(next);
    if (!next) button.current?.focus();
  }, []);
  // A closed Rspress 2.0.21 panel still handles Enter on
  // unrelated controls. Mount it on demand and keep its opening shortcut.
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (
        !focused &&
        event.code === "KeyK" &&
        (event.ctrlKey || event.metaKey)
      ) {
        event.preventDefault();
        changeFocus(true);
      }
      // Rspress indexes the active suggestion even when the result list is empty.
      if (
        focused &&
        !event.isComposing &&
        ["Enter", "ArrowUp", "ArrowDown"].includes(event.key) &&
        event.target instanceof HTMLInputElement &&
        event.target.matches(".rp-search-panel__input") &&
        !document.querySelector(".rp-suggest-item")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [focused, changeFocus]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="rp-search-button"
        aria-label={label}
        aria-expanded={focused}
        onClick={() => changeFocus(true)}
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
      {focused && (
        <NoSSR>
          <SearchPanel focused={focused} setFocused={changeFocus} />
        </NoSSR>
      )}
    </>
  );
}
