import { discoverKernel, requestKernelStop } from "@intloom/kernel/client";
import type { KernelEndpoint } from "@intloom/kernel/protocol";
import { ServiceError } from "../i18n/common.ts";

export async function stopKernel(
  info: KernelEndpoint,
  force: boolean,
  signal?: AbortSignal,
) {
  try {
    return await requestKernelStop(info, force, signal);
  } catch (error) {
    if (!(error instanceof TypeError) || signal?.aborted) throw error;
    // A lost response can mean the listener has already gone away. Never replay stop.
    const current = await discoverKernel(
      { dataDir: info.dataDir },
      signal,
    ).catch(() => {
      throw new ServiceError("stopUnknown");
    });
    if (!current) throw new ServiceError("stopLost");
    throw new ServiceError(
      current.instanceId === info.instanceId ? "stopActive" : "stopReplaced",
    );
  }
}
