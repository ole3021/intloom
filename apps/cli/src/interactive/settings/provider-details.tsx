import { color, Footer, Line, useSingleKey } from "../ui/chrome.tsx";
import { t } from "../ui/messages.ts";

export function ProviderDetails({
  title,
  description,
  close,
}: {
  title: string;
  description: string;
  close: () => void;
}) {
  useSingleKey((key) => {
    if (key.name === "escape" || key.name === "return" || key.sequence === ".")
      close();
  });
  return (
    <>
      <Line fg={color.focus}>{title}</Line>
      <scrollbox focused flexGrow={1} scrollX={false}>
        <text fg={color.ink} wrapMode="char">
          {description}
        </text>
      </scrollbox>
      <Footer hints={[t.back, t.close, t.scroll]} />
    </>
  );
}
