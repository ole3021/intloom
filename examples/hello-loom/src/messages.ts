import { z } from "zod";
import type { Condition, Weather } from "./weather.ts";

export const languageSchema = z.enum([
  "en",
  "zh-Hans",
  "zh-Hant",
  "ja",
  "ko",
  "es",
  "fr",
  "de",
  "pt",
  "ar",
]);
export type Language = z.infer<typeof languageSchema>;

export function selectLanguage(tag: string): Language {
  const locale = new Intl.Locale(tag);
  if (locale.language === "zh")
    return locale.maximize().script === "Hant" ? "zh-Hant" : "zh-Hans";
  return languageSchema.safeParse(locale.language).data ?? "en";
}

export const messages = {
  en: {
    greeting: {
      morning: "Good morning, {nickname}!",
      afternoon: "Good afternoon, {nickname}!",
      evening: "Good evening, {nickname}!",
    },
    time: "Local time",
    weatherLabel: "Weather",
    unavailable: "Local weather is unavailable.",
    weather: {
      clear: "Clear",
      partlyCloudy: "Partly cloudy",
      cloudy: "Cloudy",
      overcast: "Overcast",
      fog: "Fog or mist",
      haze: "Haze or smoke",
      dust: "Dust or sand",
      rain: "Rain",
      snow: "Snow",
      ice: "Icy precipitation",
      thunder: "Thunder",
    },
  },
  "zh-Hans": {
    greeting: {
      morning: "早上好，{nickname}！",
      afternoon: "下午好，{nickname}！",
      evening: "晚上好，{nickname}！",
    },
    time: "本地时间",
    weatherLabel: "天气",
    unavailable: "本次未能取得附近天气。",
    weather: {
      clear: "晴",
      partlyCloudy: "局部多云",
      cloudy: "多云",
      overcast: "阴",
      fog: "雾",
      haze: "霾或烟雾",
      dust: "沙尘",
      rain: "雨",
      snow: "雪",
      ice: "冻雨或冰粒等降水",
      thunder: "雷雨",
    },
  },
  "zh-Hant": {
    greeting: {
      morning: "早上好，{nickname}！",
      afternoon: "下午好，{nickname}！",
      evening: "晚上好，{nickname}！",
    },
    time: "本地時間",
    weatherLabel: "天氣",
    unavailable: "這次未能取得附近天氣。",
    weather: {
      clear: "晴",
      partlyCloudy: "局部多雲",
      cloudy: "多雲",
      overcast: "陰",
      fog: "霧",
      haze: "霾或煙霧",
      dust: "沙塵",
      rain: "雨",
      snow: "雪",
      ice: "凍雨或冰粒等降水",
      thunder: "雷雨",
    },
  },
  ja: {
    greeting: {
      morning: "おはようございます、{nickname}さん！",
      afternoon: "こんにちは、{nickname}さん！",
      evening: "こんばんは、{nickname}さん！",
    },
    time: "現地時間",
    weatherLabel: "天気",
    unavailable: "近くの天気は取得できませんでした。",
    weather: {
      clear: "晴れ",
      partlyCloudy: "晴れ時々曇り",
      cloudy: "曇り",
      overcast: "厚い雲",
      fog: "霧",
      haze: "もや・煙霧",
      dust: "砂じん",
      rain: "雨",
      snow: "雪",
      ice: "みぞれ・着氷性の降水",
      thunder: "雷",
    },
  },
  ko: {
    greeting: {
      morning: "좋은 아침이에요, {nickname}님!",
      afternoon: "안녕하세요, {nickname}님!",
      evening: "좋은 저녁이에요, {nickname}님!",
    },
    time: "현지 시간",
    weatherLabel: "날씨",
    unavailable: "주변 날씨를 가져오지 못했어요.",
    weather: {
      clear: "맑음",
      partlyCloudy: "구름 조금",
      cloudy: "구름 많음",
      overcast: "흐림",
      fog: "안개",
      haze: "연무 또는 연기",
      dust: "모래먼지",
      rain: "비",
      snow: "눈",
      ice: "진눈깨비 등 결빙성 강수",
      thunder: "천둥",
    },
  },
  es: {
    greeting: {
      morning: "¡Buenos días, {nickname}!",
      afternoon: "¡Buenas tardes, {nickname}!",
      evening: "¡Buenas noches, {nickname}!",
    },
    time: "Hora local",
    weatherLabel: "Tiempo",
    unavailable: "No se ha podido consultar el tiempo local.",
    weather: {
      clear: "Despejado",
      partlyCloudy: "Parcialmente nublado",
      cloudy: "Nublado",
      overcast: "Cubierto",
      fog: "Niebla o neblina",
      haze: "Calima o humo",
      dust: "Polvo o arena",
      rain: "Lluvia",
      snow: "Nieve",
      ice: "Precipitación helada",
      thunder: "Tormenta",
    },
  },
  fr: {
    greeting: {
      morning: "Bonjour, {nickname} !",
      afternoon: "Bonjour, {nickname} !",
      evening: "Bonsoir, {nickname} !",
    },
    time: "Heure locale",
    weatherLabel: "Météo",
    unavailable: "La météo locale est indisponible.",
    weather: {
      clear: "Ciel dégagé",
      partlyCloudy: "Partiellement nuageux",
      cloudy: "Nuageux",
      overcast: "Couvert",
      fog: "Brume ou brouillard",
      haze: "Brume sèche ou fumée",
      dust: "Poussière ou sable",
      rain: "Pluie",
      snow: "Neige",
      ice: "Précipitations verglaçantes ou glacées",
      thunder: "Orage",
    },
  },
  de: {
    greeting: {
      morning: "Guten Morgen, {nickname}!",
      afternoon: "Guten Tag, {nickname}!",
      evening: "Guten Abend, {nickname}!",
    },
    time: "Ortszeit",
    weatherLabel: "Wetter",
    unavailable: "Das örtliche Wetter ist nicht verfügbar.",
    weather: {
      clear: "Klar",
      partlyCloudy: "Leicht bewölkt",
      cloudy: "Bewölkt",
      overcast: "Bedeckt",
      fog: "Nebel oder Dunst",
      haze: "Trockener Dunst oder Rauch",
      dust: "Staub oder Sand",
      rain: "Regen",
      snow: "Schnee",
      ice: "Gefrierender oder eisförmiger Niederschlag",
      thunder: "Gewitter",
    },
  },
  pt: {
    greeting: {
      morning: "Bom dia, {nickname}!",
      afternoon: "Boa tarde, {nickname}!",
      evening: "Boa noite, {nickname}!",
    },
    time: "Hora local",
    weatherLabel: "Tempo",
    unavailable: "O tempo local não está disponível.",
    weather: {
      clear: "Céu limpo",
      partlyCloudy: "Parcialmente nublado",
      cloudy: "Nublado",
      overcast: "Encoberto",
      fog: "Névoa ou nevoeiro",
      haze: "Névoa seca ou fumaça",
      dust: "Poeira ou areia",
      rain: "Chuva",
      snow: "Neve",
      ice: "Precipitação congelante",
      thunder: "Trovoada",
    },
  },
  ar: {
    greeting: {
      morning: "صباح الخير يا {nickname}!",
      afternoon: "مساء الخير يا {nickname}!",
      evening: "مساء الخير يا {nickname}!",
    },
    time: "الوقت المحلي",
    weatherLabel: "الطقس",
    unavailable: "الطقس المحلي غير متاح.",
    weather: {
      clear: "صافٍ",
      partlyCloudy: "غائم جزئيًا",
      cloudy: "غائم",
      overcast: "ملبّد بالغيوم",
      fog: "ضباب",
      haze: "غشاوة أو دخان",
      dust: "غبار أو رمال",
      rain: "مطر",
      snow: "ثلج",
      ice: "هطول جليدي",
      thunder: "رعد",
    },
  },
} satisfies Record<Language, Messages>;

interface Messages {
  greeting: Record<"morning" | "afternoon" | "evening", string>;
  time: string;
  weatherLabel: string;
  unavailable: string;
  weather: Record<Condition, string>;
}

export function formatGreeting({
  nickname,
  language,
  hour,
  weather,
  time,
  timeZone,
}: {
  nickname: string;
  language: Language;
  hour: number;
  weather: Weather;
  time: string;
  timeZone: string;
}): string {
  const copy = messages[language];
  const period =
    hour >= 6 && hour < 12
      ? "morning"
      : hour >= 12 && hour < 18
        ? "afternoon"
        : "evening";
  const available = weather.celsius !== null || weather.sky !== null;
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
    available ? `${copy.weatherLabel}: ${details}` : copy.unavailable,
  ].join("\n");
}

export function formatUsage(
  language: Language,
  versions: { kernel: string; loom: string; declaration: string },
): string {
  const chinese = language === "zh-Hans" || language === "zh-Hant";
  const introduction =
    language === "zh-Hant"
      ? `IntLoom 使用說明
Loom 把一項任務變成可選擇的功能。
選擇 Loom，提供它需要的內容，再查看文字回覆或檔案結果。
Hello Loom 無需設定 AI 模型，也不會建立或修改你的檔案。`
      : language === "zh-Hans"
        ? `IntLoom 使用说明
Loom 把一项任务变成可选择的功能。
选择 Loom，提供它需要的内容，再查看文字回复或文件结果。
Hello Loom 无需配置 AI 模型，也不会创建或修改你的文件。`
        : `Using IntLoom
A Loom helps you complete a task with the input you provide.
Choose a Loom, supply what it needs, then read its response or file results.
Hello Loom needs no AI model setup and does not create or change your files.`;
  const versionTitle =
    language === "zh-Hant" ? "版本資訊" : chinese ? "版本信息" : "Versions";
  const formatLabel = chinese ? "包格式" : "Package format";
  return `${introduction}

${versionTitle}
IntLoom: ${versions.kernel}
Hello Loom: ${versions.loom}
${formatLabel}: ${versions.declaration}`;
}
