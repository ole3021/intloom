import { usePage } from "@rspress/core/runtime";

export function useSiteLanguage() {
  return usePage().page.lang === "zh" ? "zh" : "en";
}

export const authoringUrl = "/docs/loom-authoring/README";
