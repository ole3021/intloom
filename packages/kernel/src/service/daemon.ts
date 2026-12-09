import { listenKernel } from "./http.ts";

const [dataDir, globalModulesDir] = process.argv.slice(2);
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
    process.send?.({
      error: error instanceof Error ? error.message : "Kernel startup failed",
    });
} finally {
  if (process.connected) process.disconnect?.();
}
