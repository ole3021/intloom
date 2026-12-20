import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveLocale } from "../../src/i18n/resolve.ts";

test("the system time zone, never the UTC offset, supplies the automatic language", () => {
  for (const zone of ["Asia/Shanghai", "Asia/Urumqi"]) {
    assert.equal(resolveLocale(undefined, zone), "zh-CN");
    assert.equal(resolveLocale("auto", zone), "zh-CN");
    assert.equal(resolveLocale("en", zone), "en");
  }
  for (const zone of [
    "Asia/Hong_Kong",
    "Asia/Macau",
    "Asia/Taipei",
    "Asia/Singapore",
    "UTC",
    "Asia/Tokyo",
    undefined,
  ]) {
    assert.equal(resolveLocale("auto", zone), "en");
    assert.equal(resolveLocale("zh-CN", zone), "zh-CN");
  }
});
test("language overrides and system time zones also apply to redirected CLI output", () => {
  const bin = fileURLToPath(new URL("../../dist/bin.js", import.meta.url));
  function help(zone: string, preference = "auto") {
    return execFileSync(process.execPath, [bin, "--help"], {
      encoding: "utf8",
      env: { ...process.env, TZ: zone, INTLOOM_CLI_LANG: preference },
    });
  }
  assert.match(help("Asia/Shanghai"), /管理任务/);
  assert.equal(help("Asia/Urumqi"), help("UTC", "zh-CN"));
  assert.equal(help("Asia/Hong_Kong"), help("Asia/Shanghai", "en"));
  assert.match(help("Asia/Taipei"), /Manage Runs/);
});
