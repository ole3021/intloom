import timers from "node:timers/promises";

export const registryWaitMs = 10 * 60_000;

export async function waitForRegistry(
  label,
  read,
  deadline = Date.now() + registryWaitMs,
) {
  let backoff = 2000;
  let reason = "verification time budget exhausted";
  while (Date.now() < deadline) {
    const result = await read(deadline - Date.now());
    if ("value" in result) return result.value;
    reason = result.reason;
    const { retryAfter } = result;
    const retryMs =
      retryAfter && /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Date.parse(retryAfter ?? "") - Date.now();
    const pause = Math.min(
      deadline - Date.now(),
      Math.max(backoff, retryMs || 0),
    );
    if (pause <= 0) break;
    console.log(
      `Waiting for ${label}: ${reason}. Checking again in ${Math.ceil(pause / 1000)}s.`,
    );
    await timers.setTimeout(pause);
    backoff = Math.min(backoff * 2, 30_000);
  }
  throw new Error(`Timed out reading ${label} from npm: ${reason}`);
}

export function readRegistryJson(
  url,
  label,
  decode,
  { deadline, waitForMissing = true } = {},
) {
  return waitForRegistry(
    label,
    async (remaining) => {
      let response;
      let metadata;
      try {
        response = await fetch(url, {
          signal: AbortSignal.timeout(Math.max(1, Math.min(30_000, remaining))),
        });
        if (response.ok) metadata = await response.json();
      } catch (error) {
        if (!(error instanceof TypeError) && error.name !== "TimeoutError")
          throw error;
        return { reason: error.message };
      }
      if (response.ok) return decode(metadata);

      await response.body?.cancel();
      const { status } = response;
      const reason = `HTTP ${status}`;
      if (status === 404 && !waitForMissing) return { value: undefined };
      if (status !== 404 && status !== 408 && status !== 429 && status < 500)
        throw new Error(`Registry lookup for ${label} failed: ${reason}`);
      return { reason, retryAfter: response.headers.get("retry-after") };
    },
    deadline,
  );
}

export function lookupRegistry(
  registry,
  name,
  ref,
  waitForVersion,
  { deadline, pending, waitForMissing = Boolean(waitForVersion) } = {},
) {
  const url = `${registry}/${encodeURIComponent(name)}${ref ? `/${encodeURIComponent(ref)}` : ""}`;
  const label = ref ? `${name}@${ref}` : name;
  return readRegistryJson(
    url,
    label,
    (metadata) => {
      if (!ref) {
        if (
          metadata?.name !== name ||
          !metadata.versions ||
          !metadata["dist-tags"]
        )
          throw new Error(`Registry returned invalid metadata for ${name}`);
        return { value: metadata };
      }
      if (typeof metadata?.version !== "string")
        throw new Error(`Registry returned invalid metadata for ${label}`);
      if (waitForVersion && metadata.version !== waitForVersion)
        return {
          reason: `registry serves ${metadata.version}, expected ${waitForVersion}`,
        };
      const reason = pending?.(metadata);
      return reason ? { reason } : { value: metadata };
    },
    { deadline, waitForMissing },
  );
}
