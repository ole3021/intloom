import { useRef } from "react";
import { CopyButton, useCopy } from "../components/copy-button.tsx";
import { useSiteLanguage } from "../site.ts";

export function Command({ value }: { value: string }) {
  const code = useRef<HTMLElement>(null);
  const action = useCopy(code);
  const label = useSiteLanguage() === "zh" ? "复制" : "Copy";
  return (
    <div className="command">
      <span className="accent" aria-hidden="true">
        $
      </span>
      <code ref={code}>{value}</code>
      <CopyButton action={action} label={`${label}: ${value}`} />
    </div>
  );
}
