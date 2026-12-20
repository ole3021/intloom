import {
  useLocation,
  useNavigate,
  useNavigationType,
} from "@rspress/core/runtime";
import { useLayoutEffect } from "react";
import { useSiteLanguage } from "../site.ts";

// Both locales render these reading landmarks in the same order.
const landmarks = [
  ".home-lead",
  ".hero-command",
  ".home > section[id]",
  ".symbolbar > [id]",
  "#features [role=tablist]",
  "#relationship",
  "#cli ol > li",
  "#cli-demo",
  "#studio-scene",
  "#faq details",
  ".closing",
  ".site-footer",
].join(", ");

function homePosition(language: string) {
  const home = document.querySelector("main.home");
  if (!home) return;
  const edge =
    document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
  let index = 0;
  let top = home.getBoundingClientRect().top;
  for (const [i, block] of document.querySelectorAll(landmarks).entries()) {
    const rect = block.getBoundingClientRect();
    const readingTabs =
      block.matches("[role=tablist]") &&
      rect.bottom > edge &&
      rect.top < window.innerHeight / 2;
    if (readingTabs || Math.abs(rect.top - edge) < Math.abs(top - edge)) {
      index = i;
      top = rect.top;
      if (readingTabs) break;
    }
  }
  return {
    language,
    y: window.scrollY,
    index,
    top,
    answer: home.querySelector("details[open]")?.id,
  };
}

// Restore after Rspress resets the pathname and again when the translation renders.
export function useHomeLanguageScroll(lang: string) {
  const { state } = useLocation();
  const navigation = useNavigationType();
  const position: ReturnType<typeof homePosition> = state?.homePosition;
  useLayoutEffect(() => {
    if (navigation !== "REPLACE" || !position) return;
    if (lang === position.language) {
      window.scrollTo({ top: position.y, behavior: "instant" });
      return;
    }
    const { answer, index, top } = position;
    const item = answer && document.getElementById(answer);
    if (item instanceof HTMLDetailsElement) item.open = true;
    const block = document.querySelectorAll(landmarks)[index];
    if (block)
      window.scrollBy({
        top: block.getBoundingClientRect().top - top,
        behavior: "instant",
      });
  }, [navigation, position, lang]);
}

export function LanguageSwitch() {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const lang = useSiteLanguage();
  const zh = lang === "zh";
  const targetPath = zh
    ? pathname.replace(/^\/zh(?=\/|$)/, "") || "/"
    : `/zh${pathname}`;
  const languageLabel = zh ? "切换到英文" : "Switch to Chinese";
  return (
    <button
      type="button"
      className="language-switch"
      aria-label={languageLabel}
      title={languageLabel}
      onClick={() => {
        const position = homePosition(lang);
        navigate(
          { pathname: targetPath, search, hash },
          {
            replace: true,
            state: position && { ignoreScroll: true, homePosition: position },
          },
        );
      }}
    >
      <span aria-hidden="true">{"{"}</span>
      <span className="language-code" lang={zh ? "en" : "zh"}>
        {zh ? "EN" : "中"}
      </span>
      <span aria-hidden="true">{"}"}</span>
    </button>
  );
}
