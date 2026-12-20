import { command as english } from "../i18n/en/command.ts";
import { locale } from "../i18n/resolve.ts";

export const messages =
  locale === "zh-CN"
    ? { ...english, ...(await import("../i18n/zh-CN/command.ts")).command }
    : english;
