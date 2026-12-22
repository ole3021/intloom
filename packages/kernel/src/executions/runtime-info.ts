import type { RuntimeInfo } from "@intloom/loom-sdk/framework";

export function getRuntimeInfo(): RuntimeInfo {
  const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return Object.freeze({
    locale,
    timeZone,
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.versions.node,
  });
}
