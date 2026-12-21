import { listenKernel } from "./http.ts";
import { LoomError, toErrorData } from "../errors.ts";
import { busyError, isSqliteBusy } from "../persistence/busy.ts";
import { releaseSchema } from "../protocol/control.ts";
import { kernelBuild } from "./release.ts";

const [runtimeId, dataDir, globalModulesDir] = process.argv.slice(2);
const started = performance.now();
try {
  const release = releaseSchema.parse({ ...kernelBuild(), runtimeId });
  // Load the candidate before the old host stops. No database is opened until
  // the client confirms that the old host has relinquished its claim.
  const start = await new Promise<boolean>((resolve) => {
    process.once("message", (message) => resolve(message === "start"));
    process.once("disconnect", () => resolve(false));
    process.send?.({ prepared: release });
  });
  if (start) {
    const service = await listenKernel(
      {
        ...(dataDir && { dataDir }),
        ...(globalModulesDir && { globalModulesDir }),
      },
      release,
    );
    const close = () => {
      void service.close();
    };
    process.once("SIGTERM", close);
    process.once("SIGINT", close);
    if (process.connected) process.send?.({ ready: true });
  }
} catch (error) {
  process.exitCode = 1;
  if (process.connected)
    process.send?.(
      isSqliteBusy(error)
        ? { failure: toErrorData(busyError("startup", started)) }
        : error instanceof LoomError
          ? { failure: toErrorData(error) }
          : {
              error:
                error instanceof Error
                  ? error.message
                  : "Kernel startup failed",
            },
    );
} finally {
  if (process.connected) process.disconnect?.();
}
