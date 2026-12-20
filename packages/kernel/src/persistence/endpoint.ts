import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { z } from "zod";
import { runtimeEndpoint } from "../paths.ts";

const endpoint = z.object({
  instanceId: z.uuid(),
  pid: z.int().positive().max(2147483647),
  port: z.int().min(1).max(65535),
});

type Endpoint = z.infer<typeof endpoint>;

export async function readEndpoint(
  dataDir: string,
): Promise<Endpoint | undefined> {
  try {
    const text = await readFile(runtimeEndpoint(dataDir), "utf8");
    return endpoint.safeParse(JSON.parse(text)).data;
  } catch {
    // Missing, unreadable or malformed hints fall back to the scheduling claim.
    return undefined;
  }
}

/** Publish and remove the hint while this runtime holds the SQLite claim. */
export async function publishEndpoint(dataDir: string, info: Endpoint) {
  const path = runtimeEndpoint(dataDir);
  const temporary = `${path}.${info.instanceId}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(info), {
      mode: 0o600,
      flag: "wx",
    });
    await rename(temporary, path);
  } catch {
    await unlink(temporary).catch(() => {});
    return;
  }
  return async () => {
    if ((await readEndpoint(dataDir))?.instanceId === info.instanceId)
      await unlink(path).catch(() => {});
  };
}
