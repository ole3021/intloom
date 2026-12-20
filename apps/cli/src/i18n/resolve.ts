export type Locale = "en" | "zh-CN";

export function resolveLocale(
  preference: string | undefined,
  timeZone: string | undefined,
): Locale {
  if (preference === "en" || preference === "zh-CN") return preference;
  return timeZone === "Asia/Shanghai" || timeZone === "Asia/Urumqi"
    ? "zh-CN"
    : "en";
}

export const locale = resolveLocale(
  process.env.INTLOOM_CLI_LANG,
  Intl.DateTimeFormat().resolvedOptions().timeZone,
);

export const isTerminal = Boolean(
  process.stdin.isTTY &&
    process.stdout.isTTY &&
    process.stderr.isTTY &&
    process.env.TERM !== "dumb",
);
