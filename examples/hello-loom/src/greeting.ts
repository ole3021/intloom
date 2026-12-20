import { formatUsage, messages, type Versions } from "./messages.ts";
import type { Weather } from "./weather.ts";

function supported(language: string): language is keyof typeof messages {
  return Object.hasOwn(messages, language);
}

export function formatWelcome({
  nickname,
  locale,
  timeZone,
  now,
  weather,
  versions,
}: {
  nickname: string;
  locale: string;
  timeZone: string;
  now: Date;
  weather: Weather;
  versions: Versions;
}): string {
  const tag = new Intl.Locale(locale);
  const preferred =
    tag.language === "zh"
      ? tag.maximize().script === "Hant"
        ? "zh-Hant"
        : "zh-Hans"
      : tag.language;
  const language = supported(preferred) ? preferred : "en";
  const copy = messages[language];
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(now);
  const hour = Number(
    new Intl.DateTimeFormat("en", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  const period =
    hour >= 6 && hour < 12
      ? "morning"
      : hour >= 12 && hour < 18
        ? "afternoon"
        : "evening";
  const details = [
    weather.city,
    weather.sky ? copy.weather[weather.sky] : null,
    weather.celsius === null
      ? null
      : `${new Intl.NumberFormat(language).format(weather.celsius)} °C`,
  ]
    .filter(Boolean)
    .join(" · ");

  return [
    copy.greeting[period].replace("{nickname}", () => nickname),
    `${copy.time}: ${time} (${timeZone})`,
    weather.celsius === null && weather.sky === null
      ? copy.unavailable
      : `${copy.weatherLabel}: ${details}`,
    "",
    formatUsage(language, versions),
    "",
  ].join("\n");
}
