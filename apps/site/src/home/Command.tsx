import { IconCopy, IconCopyCheck } from "@tabler/icons-react";
import { useRef } from "react";
import { useCopy } from "./use-copy.ts";

export function Command({ value }: { value: string }) {
  const code = useRef<HTMLElement>(null);
  const { state, label, copy } = useCopy(code);
  const Icon = state === "copied" ? IconCopyCheck : IconCopy;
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
