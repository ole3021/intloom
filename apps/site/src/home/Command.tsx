import { IconCopy, IconCopyCheck } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useSiteLanguage } from "../site.ts";

export function Command({ value }: { value: string }) {
  const zh = useSiteLanguage() === "zh";
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  const timeout = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  const label = copied ? (zh ? "已复制" : "copied") : zh ? "复制" : "copy";
  const Icon = copied ? IconCopyCheck : IconCopy;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const selection = window.getSelection();
      if (!selection || !code.current) return;
      selection.selectAllChildren(code.current);
      // Embedded browsers may allow a user-initiated copy but not Clipboard API writes.
      if (!document.execCommand("copy")) return;
      selection.removeAllRanges();
    }
    window.clearTimeout(timeout.current);
    setCopied(true);
    timeout.current = window.setTimeout(() => setCopied(false), 2000);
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
        data-copied={copied || undefined}
        title={label}
        aria-label={`${label}: ${value}`}
        onClick={copy}
      >
        <Icon size={16} aria-hidden="true" />
      </button>
      <span role="status" className="sr-only">
        {copied ? label : ""}
      </span>
    </div>
  );
}
