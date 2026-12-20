import { listenKernel } from "./http.ts";
import { toErrorData } from "../errors.ts";
import { busyError, isSqliteBusy } from "../persistence/busy.ts";

const [dataDir, globalModulesDir] = process.argv.slice(2);
const started = performance.now();
try {
  const service = await listenKernel({
    ...(dataDir && { dataDir }),
    ...(globalModulesDir && { globalModulesDir }),
  });
  const close = () => {
    void service.close();
  };
  process.once("SIGTERM", close);
  process.once("SIGINT", close);
  if (process.connected) process.send?.({ ready: true });
} catch (error) {
  process.exitCode = 1;
  if (process.connected)
    process.send?.(
      isSqliteBusy(error)
        ? { failure: toErrorData(busyError("startup", started)) }
        : {
            error:
              error instanceof Error ? error.message : "Kernel startup failed",
          },
    );
} finally {
  if (process.connected) process.disconnect?.();
}
