import { probeKernel, type KernelClient } from "@intloom/kernel/client";
import { ServiceError } from "../i18n/common.ts";

export async function stopKernel(
  client: KernelClient,
  force: boolean,
  signal?: AbortSignal,
) {
  try {
    return await client.call("stop", { force }, signal);
  } catch (error) {
    if (!(error instanceof TypeError) || signal?.aborted) throw error;
    // A lost response can mean the listener has already gone away. Never replay stop.
    const current = await probeKernel(
      { dataDir: client.info.dataDir },
      signal,
    ).catch(() => {
      throw new ServiceError("stopUnknown");
    });
    if (!current) throw new ServiceError("stopLost");
    throw new ServiceError(
      current.info.instanceId === client.info.instanceId
        ? "stopActive"
        : "stopReplaced",
    );
  }
}
