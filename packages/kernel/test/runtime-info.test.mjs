import assert from "node:assert/strict";
import { test } from "node:test";
import { getRuntimeInfo } from "../src/executions/runtime-info.ts";

test("runtime information is a frozen five-field execution-process projection", () => {
  const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const info = getRuntimeInfo();
  assert.deepEqual(info, {
    locale,
    timeZone,
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.versions.node,
  });
  assert.ok(Object.isFrozen(info));
  assert.throws(() => {
    info.locale = "other";
  }, TypeError);
});
