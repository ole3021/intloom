import { IconCopy, IconCopyCheck } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useSiteLanguage } from "../site.ts";

export function Command({ value }: { value: string }) {
  const zh = useSiteLanguage() === "zh";
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const code = useRef<HTMLElement>(null);
  const timeout = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  const label = {
    idle: zh ? "复制" : "Copy",
    copied: zh ? "已复制" : "Copied",
    manual: zh ? "手动复制" : "Copy manually",
  }[state];
  const Icon = state === "copied" ? IconCopyCheck : IconCopy;
  async function copy() {
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      const selection = window.getSelection();
      if (selection && code.current) {
        selection.selectAllChildren(code.current);
        // Keep the command selected for manual copy if the browser denies both methods.
        copied = document.execCommand?.("copy");
        if (copied) selection.removeAllRanges();
      }
    }
    window.clearTimeout(timeout.current);
    setState(copied ? "copied" : "manual");
    timeout.current = window.setTimeout(
      () => setState("idle"),
      copied ? 2000 : 5000,
    );
  }
  return (
    <div className="command">
      <span className="accent" aria-hidden="true">
        $
      </span>
      <code ref={code}>{value}</code>
      <button
        type="button"
        className="copy"
        data-copied={state === "copied" || undefined}
        data-manual={state === "manual" || undefined}
        title={label}
        aria-label={`${label}: ${value}`}
        onClick={copy}
      >
        {state === "manual" ? label : <Icon size={16} aria-hidden="true" />}
      </button>
      <span role="status" className="sr-only">
        {state === "idle" ? "" : label}
      </span>
    </div>
  );
}
