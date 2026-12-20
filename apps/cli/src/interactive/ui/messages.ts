import { locale } from "../../i18n/resolve.ts";

export const t = (
  locale === "zh-CN"
    ? await import("../../i18n/zh-CN/interactive.ts")
    : await import("../../i18n/en/interactive.ts")
).interactive;
const dateTime = new Intl.DateTimeFormat(locale, {
  dateStyle: "short",
  timeStyle: "short",
});
export function date(iso: string) {
  return dateTime.format(new Date(iso));
}
