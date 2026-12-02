import assert from "node:assert/strict";
import { test } from "node:test";
import hello, {
  helloInputSchema,
} from "../../examples/hello-loom/src/hello.ts";
import {
  formatUsage,
  selectLanguage,
} from "../../examples/hello-loom/src/messages.ts";
import { localWeather } from "../../examples/hello-loom/src/weather.ts";

const weatherReport = {
  nearest_area: [{ areaName: [{ value: "Example City" }] }],
  current_condition: [{ temp_C: "0", weatherCode: "113" }],
};

test("Hello accepts a trimmed, nonblank, single-line nickname of at most 50 characters", () => {
  const nickname = "😀".repeat(50);
  assert.equal(
    helloInputSchema.parse({ nickname: ` ${nickname} ` }).nickname,
    nickname,
  );
  for (const [nickname, message] of [
    [42, "Enter your nickname as text."],
    [" \t ", "Your nickname cannot be blank."],
    [
      "Ada\nLovelace",
      "Use one line without control characters for your nickname.",
    ],
    ["😀".repeat(51), "Use at most 50 characters for your nickname."],
  ]) {
    const result = helloInputSchema.safeParse({ nickname });
    assert.equal(result.success, false);
    assert.deepEqual(
      result.error.issues.map((issue) => issue.message),
      [message],
    );
  }
});

test("Hello returns a timed greeting, weather and a user-facing introduction", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.method(globalThis, "fetch", async () => Response.json(weatherReport));
  const versions = { kernel: "2.0.0", loom: "3.0.0", declaration: "0.6" };
  const context = {
    signal: new AbortController().signal,
    kernel: { version: versions.kernel },
    loom: {
      name: "@example/hello",
      version: versions.loom,
      schemaVersion: versions.declaration,
    },
    runtime: {
      locale: "en-US",
      timeZone: "UTC",
      platform: "test",
      arch: "test",
      nodeVersion: "test",
    },
  };
  for (const [hour, greeting] of [
    [6, "Good morning"],
    [12, "Good afternoon"],
    [18, "Good evening"],
  ]) {
    t.mock.timers.setTime(Date.UTC(2026, 0, 1, hour));
    const response = await hello.fn({ nickname: "Ada" }, context);
    assert.ok(response.startsWith(`${greeting}, Ada!`));
    assert.ok(response.includes("Example City · Clear · 0 °C"));
    assert.ok(
      response.includes(
        "IntLoom: 2.0.0\nHello Loom: 3.0.0\nPackage format: 0.6",
      ),
    );
    assert.doesNotMatch(response, /Code|Agent|Workflow|Kernel|meeting-notes/);
  }
  assert.match(formatUsage("zh-Hant", versions), /使用說明/);
  assert.equal(selectLanguage("ru-RU"), "en");
});

test("Hello weather degrades on service failure but preserves cancellation", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json(weatherReport),
  );
  const controller = new AbortController();
  assert.deepEqual(await localWeather(controller.signal), {
    city: "Example City",
    celsius: 0,
    sky: "clear",
  });
  fetch.mock.mockImplementation(
    async () => new Response(null, { status: 503 }),
  );
  assert.deepEqual(await localWeather(controller.signal), {
    city: null,
    celsius: null,
    sky: null,
  });
  controller.abort();
  await assert.rejects(localWeather(controller.signal), { name: "AbortError" });
});
