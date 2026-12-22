import { openRuntime, type KernelOptions } from "./runtime.ts";
import { applicationOperations } from "./operations.ts";
import type {
  KernelOperations,
  SubscribeRunStateOptions,
  RunStateEvent,
} from "./protocol/index.ts";
export interface Kernel {
  readonly dataDir: string;
  readonly instanceId: string;
  call<K extends keyof KernelOperations>(
    operation: K,
    input: KernelOperations[K]["input"],
  ): Promise<KernelOperations[K]["result"]>;
  subscribeRunState(
    runId: string,
    options: SubscribeRunStateOptions,
  ): AsyncIterable<RunStateEvent>;
  confirmStopped(
    runId: string,
    confirmation: { processesStopped: true },
  ): Promise<void>;
  close(): Promise<void>;
}
export async function openKernel(options: KernelOptions = {}): Promise<Kernel> {
  const runtime = await openRuntime(options);
  const { call } = applicationOperations(runtime, () => {});
  return {
    call,
    instanceId: runtime.instanceId,
    dataDir: runtime.dataDir,
    subscribeRunState: runtime.subscribeRunState,
    async confirmStopped(runId, confirmation) {
      await runtime.finalizeInterruptedRun(runId, confirmation);
    },
    close: runtime.stop,
  };
}
