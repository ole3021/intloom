import assert from "node:assert/strict";
import { test } from "node:test";
import { formatWelcome } from "../src/greeting.ts";
import { helloInputSchema } from "../main.ts";
import { localWeather } from "../src/weather.ts";

test("Hello accepts a trimmed, nonblank, single-line nickname of at most 50 Unicode code points", () => {
  const nickname = "😀".repeat(50);
  assert.equal(
    helloInputSchema.parse({ nickname: ` ${nickname} ` }).nickname,
    nickname,
  );
  for (const unit of ["e\u0301", "🇨🇳"]) {
    assert.ok(
      helloInputSchema.safeParse({ nickname: unit.repeat(25) }).success,
    );
    assert.equal(
      helloInputSchema.safeParse({ nickname: unit.repeat(26) }).success,
      false,
    );
  }
  assert.ok(helloInputSchema.safeParse({ nickname: "é".repeat(50) }).success);
  for (const [nickname, message] of [
    [42, "Enter your nickname as text."],
    [" \t ", "Your nickname cannot be blank."],
    [
      "Ada\nLovelace",
      "Use one line without control characters for your nickname.",
    ],
    ["😀".repeat(51), "Use at most 50 Unicode code points for your nickname."],
  ]) {
    const result = helloInputSchema.safeParse({ nickname });
    assert.equal(result.success, false);
    assert.deepEqual(
      result.error.issues.map((issue) => issue.message),
      [message],
    );
  }
});

const welcome = {
  nickname: "Ada",
  locale: "en-US",
  timeZone: "Asia/Shanghai",
  weather: { city: "Example City", celsius: 0, sky: "clear" },
  versions: { loom: "0.8.0", declaration: "0.8" },
};

test("the greeting uses local time, literal names and weather", () => {
  for (const [utc, greeting] of [
    [22, "Good morning"],
    [4, "Good afternoon"],
    [10, "Good evening"],
  ]) {
    const now = new Date(Date.UTC(2026, 0, 1, utc));
    const response = formatWelcome({ ...welcome, now, nickname: "$&" });
    assert.ok(response.startsWith(`${greeting}, $&!`));
    assert.match(
      response,
      /\(Asia\/Shanghai\)\nWeather: Example City · Clear · 0 °C/,
    );
    assert.doesNotMatch(response, /Code|Agent|Workflow|Kernel|meeting-notes/);
  }
});

test("the greeting lists the Loom version and package format without the Intloom version", () => {
  for (const [locale, heading, format] of [
    ["en-US", "Versions", "Package format"],
    ["zh-CN", "版本信息", "包格式"],
    ["zh-TW", "版本資訊", "包格式"],
  ]) {
    const response = formatWelcome({ ...welcome, now: new Date(0), locale });
    assert.ok(
      response.endsWith(`${heading}\nHello Loom: 0.8.0\n${format}: 0.8\n`),
    );
    assert.doesNotMatch(response, /Intloom[:：]|\bIntloom\s+v?\d+\./i);
  }
});

test("Chinese introductions follow the script and unsupported languages fall back to English", () => {
  const now = new Date("2026-01-01T04:00:00Z");
  const text = (locale) => formatWelcome({ ...welcome, now, locale });
  assert.match(text("zh-TW"), /使用說明/);
  assert.match(text("zh-CN"), /使用说明/);
  assert.match(text("ru-RU"), /^Good afternoon, Ada!/);
});

test("weather handles zero degrees, service failures and cancellation", async (t) => {
  const controller = new AbortController();
  const { signal } = controller;
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      nearest_area: [{ areaName: [{ value: "Example City" }] }],
      current_condition: [{ temp_C: "0", weatherCode: "113" }],
    }),
  );
  assert.deepEqual(await localWeather(signal), welcome.weather);
  assert.equal(fetch.mock.calls[0].arguments[0], "https://wttr.in/?format=j1");
  fetch.mock.mockImplementation(
    async () => new Response(null, { status: 503 }),
  );
  const weather = await localWeather(signal);
  assert.deepEqual(weather, { city: null, celsius: null, sky: null });
  assert.match(
    formatWelcome({ ...welcome, now: new Date(0), weather }),
    /Local weather is unavailable/,
  );
  fetch.mock.mockImplementation(async () => {
    controller.abort();
    throw signal.reason;
  });
  await assert.rejects(localWeather(signal), { name: "AbortError" });
  await assert.rejects(localWeather(signal), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 3);
});
