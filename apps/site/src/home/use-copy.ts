import { type RefObject, useEffect, useRef, useState } from "react";
import { useSiteLanguage } from "../site.ts";

export function useCopy(
  target: RefObject<HTMLElement | null>,
  action?: string,
) {
  const zh = useSiteLanguage() === "zh";
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const timeout = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  const label = {
    idle: action ?? (zh ? "复制" : "Copy"),
    copied: zh ? "已复制" : "Copied",
    manual: zh ? "手动复制" : "Copy manually",
  }[state];

  function reset() {
    window.clearTimeout(timeout.current);
    setState("idle");
  }

  async function copy() {
    const element = target.current;
    if (!element) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(element.innerText);
      copied = true;
    } catch {
      const selection = window.getSelection();
      if (selection) {
        selection.selectAllChildren(element);
        // Leave just the requested text selected if both clipboard methods fail.
        copied = document.execCommand?.("copy");
        if (copied) selection.removeAllRanges();
      }
    }
    window.clearTimeout(timeout.current);
    setState(copied ? "copied" : "manual");
    timeout.current = window.setTimeout(reset, copied ? 2000 : 5000);
  }

  return { state, label, copy, reset };
}
