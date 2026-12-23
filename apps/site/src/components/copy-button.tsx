import { IconCheck, IconCopy, IconX } from "@tabler/icons-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useSiteLanguage } from "../site.ts";

const icons = { idle: IconCopy, copied: IconCheck, failed: IconX };

function copySelection(element: HTMLElement, text: string) {
  const selection = window.getSelection();
  if (!selection) return false;
  selection.selectAllChildren(element);
  // Copy the same plain text as writeText, including Rspress's exclusions.
  function onCopy(event: ClipboardEvent) {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  }
  document.addEventListener("copy", onCopy);
  try {
    if (!document.execCommand?.("copy")) return false;
    selection.removeAllRanges();
    return true;
  } catch {
    return false;
  } finally {
    document.removeEventListener("copy", onCopy);
  }
}

export function useCopy(
  target: RefObject<HTMLElement | null>,
  getText = (element: HTMLElement) => element.innerText,
) {
  const [state, setState] = useState<keyof typeof icons>("idle");
  const timeout = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);

  function reset() {
    window.clearTimeout(timeout.current);
    setState("idle");
  }

  async function copy() {
    const element = target.current;
    if (!element) return;
    const text = getText(element);
    let copied: boolean;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = copySelection(element, text);
    }
    window.clearTimeout(timeout.current);
    setState(copied ? "copied" : "failed");
    timeout.current = window.setTimeout(reset, copied ? 2000 : 5000);
  }

  return { state, copy, reset };
}

export function CopyButton({
  action: { state, copy },
  label,
  showLabel,
  disabled,
}: {
  action: ReturnType<typeof useCopy>;
  label: string;
  showLabel?: boolean;
  disabled?: boolean;
}) {
  const zh = useSiteLanguage() === "zh";
  const Icon = icons[state];
  const feedback = {
    idle: "",
    copied: zh ? "已复制" : "Copied",
    failed: zh ? "复制失败" : "Copy failed",
  };
  return (
    <>
      <button
        type="button"
        className="copy"
        aria-label={label}
        disabled={disabled}
        data-state={state}
        onClick={copy}
      >
        <Icon size={17} aria-hidden="true" />
        {showLabel && label}
      </button>
      <span role="status" className="sr-only">
        {feedback[state]}
      </span>
    </>
  );
}
