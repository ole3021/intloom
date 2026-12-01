import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useSiteLanguage } from "../site.ts";

export function Command({ value }: { value: string }) {
  const zh = useSiteLanguage() === "zh";
  const [result, setResult] = useState<"copied" | "error" | null>(null);
  useEffect(() => {
    if (result !== "copied") return;
    const timeout = window.setTimeout(() => setResult(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [result]);
  const label =
    result === "copied" ? (zh ? "已复制" : "copied") : zh ? "复制" : "copy";
  const Icon = result === "copied" ? IconCheck : IconCopy;
  return (
    <div className="command">
      <span className="accent" aria-hidden="true">
        $
      </span>
      <code>{value}</code>
      <button
        type="button"
        className="copy"
        data-copied={result === "copied" || undefined}
        title={label}
        aria-label={`${label}: ${value}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setResult("copied");
          } catch {
            setResult("error");
          }
        }}
      >
        <Icon size={16} aria-hidden="true" />
      </button>
      <span
        role="status"
        className={result === "error" ? "copy-error" : "sr-only"}
      >
        {result === "error"
          ? zh
            ? "请手动复制命令"
            : "Select the command to copy manually."
          : result === "copied"
            ? label
            : ""}
      </span>
    </div>
  );
}
